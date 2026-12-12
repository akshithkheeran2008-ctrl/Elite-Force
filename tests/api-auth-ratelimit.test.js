/**
 * Optional AI-endpoint hardening (api/nvidia.js core + adapters,
 * api/token.js): Supabase HS256 JWT verification, server-issued app
 * tokens, and distributed Upstash rate limiting — all inert when
 * their env vars are unset, which these tests also pin down.
 *
 * Tokens are hand-minted with node:crypto; Upstash and NVIDIA are
 * mocked fetch implementations. Env vars set here are always cleaned
 * up in afterEach so other suites are unaffected.
 */
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler, {
  AI_TOKEN_TTL_SECONDS,
  JWT_CLOCK_SKEW_SECONDS,
  checkUpstashRateLimit,
  handleAiRequest,
  handleTokenRequest,
  issueAiToken,
  verifyAiToken,
  verifySupabaseJwt
} from '../api/nvidia.js';
import tokenHandler from '../api/token.js';
import { handler as netlifyHandler } from '../netlify/functions/nvidia.js';
import { handler as netlifyTokenHandler } from '../netlify/functions/token.js';
import { callAi, clearAiTokenCache } from '../src/services/aiClient.js';

const ENV_KEYS = [
  'NVIDIA_API_KEY',
  'NVIDIA_MODEL',
  'SUPABASE_JWT_SECRET',
  'AI_TOKEN_SECRET',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN'
];

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  clearAiTokenCache();
});

afterEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearAiTokenCache();
});

const TEST_KEY = 'test-key-KEYMARKER-1234567890';
const JWT_SECRET = 'test-jwt-secret-for-hs256-signing';
const TOKEN_SECRET = 'test-app-token-secret-0123456789abcdef';
const noSleep = () => Promise.resolve();
const NOW_MS = 1_800_000_000_000;
const NOW_S = Math.floor(NOW_MS / 1000);

function nvidiaSuccess(text = 'AI answer here') {
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: text } }] })
  };
}

const HEADERS = {
  host: 'eliteforce-three.vercel.app',
  origin: 'https://eliteforce-three.vercel.app',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
  'x-real-ip': '203.0.113.10'
};

function post(headers = HEADERS, body = { task: 'tutor', input: 'hi' }) {
  return { method: 'POST', headers, body };
}

function baseOptions(fetchImpl, extra = {}) {
  return {
    apiKey: TEST_KEY,
    fetchImpl,
    sleepImpl: noSleep,
    rateLimitStore: new Map(),
    now: NOW_MS,
    ...extra
  };
}

/** Hand-mint an HS256 JWT the way Supabase would. */
function mintJwt(payload, { secret = JWT_SECRET, header = { alg: 'HS256', typ: 'JWT' } } = {}) {
  const encode = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const signingInput = `${encode(header)}.${encode(payload)}`;
  const signature = createHmac('sha256', secret).update(signingInput).digest('base64url');
  return `${signingInput}.${signature}`;
}

function validPayload(extra = {}) {
  return {
    sub: 'user-uuid-1',
    aud: 'authenticated',
    role: 'authenticated',
    iat: NOW_S - 60,
    exp: NOW_S + 3600,
    ...extra
  };
}

function withBearer(token) {
  return { ...HEADERS, authorization: `Bearer ${token}` };
}

describe('Supabase JWT auth (SUPABASE_JWT_SECRET set)', () => {
  it('accepts a valid HS256 token', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess('jwt ok'));
    const result = await handleAiRequest(
      post(withBearer(mintJwt(validPayload()))),
      baseOptions(fetchImpl, { jwtSecret: JWT_SECRET })
    );
    expect(result.status).toBe(200);
    expect(result.json.text).toBe('jwt ok');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('401s generically with no header, and never calls upstream', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(post(), baseOptions(fetchImpl, { jwtSecret: JWT_SECRET }));
    expect(result.status).toBe(401);
    expect(result.json).toEqual({
      ok: false,
      error: 'Authentication required.',
      code: 'UNAUTHORIZED'
    });
    expect(result.headers['WWW-Authenticate']).toBe('Bearer');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('401s an expired token (beyond the clock-skew tolerance)', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const expired = mintJwt(validPayload({ exp: NOW_S - JWT_CLOCK_SKEW_SECONDS - 60 }));
    const result = await handleAiRequest(
      post(withBearer(expired)),
      baseOptions(fetchImpl, { jwtSecret: JWT_SECRET })
    );
    expect(result.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
    // Within the stated skew tolerance it still verifies.
    const justExpired = mintJwt(validPayload({ exp: NOW_S - JWT_CLOCK_SKEW_SECONDS + 5 }));
    expect(verifySupabaseJwt(justExpired, JWT_SECRET, { nowSeconds: NOW_S })).toBe(true);
  });

  it('401s a wrong-signature token without leaking which check failed', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const forged = mintJwt(validPayload(), { secret: 'attacker-secret' });
    const result = await handleAiRequest(
      post(withBearer(forged)),
      baseOptions(fetchImpl, { jwtSecret: JWT_SECRET })
    );
    expect(result.status).toBe(401);
    expect(JSON.stringify(result.json)).not.toMatch(/signature|expired|audience/i);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects alg=none and other algs before signature checks', async () => {
    const encode = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
    const noneToken = `${encode({ alg: 'none', typ: 'JWT' })}.${encode(validPayload())}.`;
    expect(verifySupabaseJwt(noneToken, JWT_SECRET, { nowSeconds: NOW_S })).toBe(false);
    const hs384 = mintJwt(validPayload(), { header: { alg: 'HS384', typ: 'JWT' } });
    expect(verifySupabaseJwt(hs384, JWT_SECRET, { nowSeconds: NOW_S })).toBe(false);
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(
      post(withBearer(noneToken)),
      baseOptions(fetchImpl, { jwtSecret: JWT_SECRET })
    );
    expect(result.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects wrong audience (anon/service_role key JWTs) and missing exp/sub', () => {
    const opts = { nowSeconds: NOW_S };
    expect(verifySupabaseJwt(mintJwt(validPayload({ aud: 'anon' })), JWT_SECRET, opts)).toBe(false);
    expect(
      verifySupabaseJwt(mintJwt(validPayload({ aud: 'service_role' })), JWT_SECRET, opts)
    ).toBe(false);
    const noExp = validPayload();
    delete noExp.exp;
    expect(verifySupabaseJwt(mintJwt(noExp), JWT_SECRET, opts)).toBe(false);
    const noSub = validPayload();
    delete noSub.sub;
    expect(verifySupabaseJwt(mintJwt(noSub), JWT_SECRET, opts)).toBe(false);
    expect(verifySupabaseJwt('not-a-jwt', JWT_SECRET, opts)).toBe(false);
    expect(verifySupabaseJwt(mintJwt(validPayload()), '', opts)).toBe(false);
  });

  it('requires no auth when the secret is unset (demo behaviour)', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess('open demo'));
    const result = await handleAiRequest(post(), baseOptions(fetchImpl));
    expect(result.status).toBe(200);
    expect(result.json.text).toBe('open demo');
  });
});

describe('server-issued app token (AI_TOKEN_SECRET)', () => {
  it('issue/verify round-trips with a 10-minute TTL and a nonce', () => {
    const issued = issueAiToken(TOKEN_SECRET, { nowSeconds: NOW_S });
    expect(issued).not.toBeNull();
    expect(issued.expiresInSeconds).toBe(AI_TOKEN_TTL_SECONDS);
    expect(AI_TOKEN_TTL_SECONDS).toBe(600);
    expect(issued.expiresAt).toBe((NOW_S + 600) * 1000);
    expect(verifyAiToken(issued.token, TOKEN_SECRET, { nowSeconds: NOW_S })).toBe(true);
    const payload = JSON.parse(
      Buffer.from(issued.token.split('.')[1], 'base64url').toString('utf8')
    );
    expect(payload.iat).toBe(NOW_S);
    expect(payload.exp).toBe(NOW_S + 600);
    expect(typeof payload.nonce).toBe('string');
    expect(payload.nonce.length).toBeGreaterThan(0);
    // Two issues never share a token (random nonce).
    expect(issueAiToken(TOKEN_SECRET, { nowSeconds: NOW_S }).token).not.toBe(issued.token);
  });

  it('rejects expired, tampered, wrong-secret and malformed tokens', () => {
    const issued = issueAiToken(TOKEN_SECRET, { nowSeconds: NOW_S });
    expect(
      verifyAiToken(issued.token, TOKEN_SECRET, {
        nowSeconds: NOW_S + 600 + JWT_CLOCK_SKEW_SECONDS + 1
      })
    ).toBe(false);
    const [version, payloadSegment, signature] = issued.token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ iat: NOW_S, exp: NOW_S + 999999, nonce: 'x' }),
      'utf8'
    ).toString('base64url');
    expect(
      verifyAiToken(`${version}.${tamperedPayload}.${signature}`, TOKEN_SECRET, {
        nowSeconds: NOW_S
      })
    ).toBe(false);
    // Flip the FIRST signature character: it encodes a full 6 bits of
    // the first HMAC byte, so the decoded signature always changes.
    // (Flipping the last character is flaky — it may only alter
    // base64url padding bits and decode to identical bytes.)
    const flipped = `${version}.${payloadSegment}.${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`;
    expect(verifyAiToken(flipped, TOKEN_SECRET, { nowSeconds: NOW_S })).toBe(false);
    expect(verifyAiToken(issued.token, 'another-secret-0123456789', { nowSeconds: NOW_S })).toBe(
      false
    );
    expect(verifyAiToken('garbage', TOKEN_SECRET, { nowSeconds: NOW_S })).toBe(false);
    expect(verifyAiToken('', TOKEN_SECRET, { nowSeconds: NOW_S })).toBe(false);
  });

  it('treats an unset/too-short secret as unconfigured on both sides', async () => {
    expect(issueAiToken('')).toBeNull();
    expect(issueAiToken('short')).toBeNull();
    expect(verifyAiToken('v1.x.y', 'short')).toBe(false);
    const fetchImpl = vi.fn(async () => nvidiaSuccess('open demo'));
    const result = await handleAiRequest(post(), baseOptions(fetchImpl, { tokenSecret: 'short' }));
    expect(result.status).toBe(200);
  });

  it('AI endpoint requires the header when the secret is set', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess('token ok'));
    const options = baseOptions(fetchImpl, { tokenSecret: TOKEN_SECRET });
    const missing = await handleAiRequest(post(), options);
    expect(missing.status).toBe(401);
    expect(missing.json.code).toBe('UNAUTHORIZED');
    expect(fetchImpl).not.toHaveBeenCalled();

    const issued = issueAiToken(TOKEN_SECRET, { nowSeconds: NOW_S });
    const ok = await handleAiRequest(
      post({ ...HEADERS, 'x-eliteforce-token': issued.token }),
      options
    );
    expect(ok.status).toBe(200);
    expect(ok.json.text).toBe('token ok');
  });

  it('either credential passes when both secrets are set', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess('either ok'));
    const options = baseOptions(fetchImpl, {
      jwtSecret: JWT_SECRET,
      tokenSecret: TOKEN_SECRET
    });
    const issued = issueAiToken(TOKEN_SECRET, { nowSeconds: NOW_S });
    const viaToken = await handleAiRequest(
      post({ ...HEADERS, 'x-eliteforce-token': issued.token }),
      options
    );
    expect(viaToken.status).toBe(200);
    const viaJwt = await handleAiRequest(post(withBearer(mintJwt(validPayload()))), options);
    expect(viaJwt.status).toBe(200);
    const neither = await handleAiRequest(
      post({ ...HEADERS, 'x-eliteforce-token': 'v1.bad.bad' }),
      options
    );
    expect(neither.status).toBe(401);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('token issuance endpoint core', () => {
  it('503s TOKEN_NOT_CONFIGURED when the secret is unset', async () => {
    const result = await handleTokenRequest(post(HEADERS, {}), {});
    expect(result.status).toBe(503);
    expect(result.json.code).toBe('TOKEN_NOT_CONFIGURED');
  });

  it('issues a verifiable token behind the same origin guards', async () => {
    const options = { tokenSecret: TOKEN_SECRET, rateLimitStore: new Map(), now: NOW_MS };
    const ok = await handleTokenRequest(post(HEADERS, {}), options);
    expect(ok.status).toBe(200);
    expect(ok.json.ok).toBe(true);
    expect(verifyAiToken(ok.json.token, TOKEN_SECRET, { nowSeconds: NOW_S })).toBe(true);
    expect(ok.json.expiresInSeconds).toBe(600);

    const crossOrigin = await handleTokenRequest(
      post({ ...HEADERS, origin: 'https://evil.example.com' }, {}),
      options
    );
    expect(crossOrigin.status).toBe(403);
    const wrongType = await handleTokenRequest(
      post({ ...HEADERS, 'content-type': 'text/plain' }, {}),
      options
    );
    expect(wrongType.status).toBe(415);
    const wrongMethod = await handleTokenRequest({ method: 'GET', headers: HEADERS }, options);
    expect(wrongMethod.status).toBe(405);
  });

  it('rate-limits issuance per IP with Retry-After, separate from the AI bucket', async () => {
    const store = new Map();
    const options = {
      tokenSecret: TOKEN_SECRET,
      rateLimitStore: store,
      rateLimitMax: 2,
      rateLimitWindowMs: 60000,
      now: NOW_MS
    };
    expect((await handleTokenRequest(post(HEADERS, {}), options)).status).toBe(200);
    expect((await handleTokenRequest(post(HEADERS, {}), options)).status).toBe(200);
    const blocked = await handleTokenRequest(post(HEADERS, {}), options);
    expect(blocked.status).toBe(429);
    expect(blocked.json.code).toBe('RATE_LIMITED');
    expect(blocked.headers['Retry-After']).toBe('60');
    // The AI bucket for the same IP is untouched by issuance.
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const issued = issueAiToken(TOKEN_SECRET, { nowSeconds: NOW_S });
    const ai = await handleAiRequest(
      post({ ...HEADERS, 'x-eliteforce-token': issued.token }),
      baseOptions(fetchImpl, {
        tokenSecret: TOKEN_SECRET,
        rateLimitStore: store,
        rateLimitMax: 2,
        rateLimitWindowMs: 60000
      })
    );
    expect(ai.status).toBe(200);
  });
});

/** Fake Upstash REST: counts EVAL calls per key, fixed window. */
function fakeUpstash({ ttl = 420 } = {}) {
  const counts = new Map();
  const calls = [];
  const fetchImpl = vi.fn(async (url, options) => {
    calls.push({ url, options });
    const command = JSON.parse(options.body);
    expect(command[0]).toBe('EVAL');
    const key = command[3];
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return { ok: true, status: 200, json: async () => ({ result: [count, ttl] }) };
  });
  return { fetchImpl, calls, counts };
}

const UPSTASH = {
  upstashUrl: 'https://fake-redis.upstash.io',
  upstashToken: 'test-upstash-token'
};

describe('distributed rate limit (Upstash)', () => {
  it('counts in the shared store and 429s over the limit with Retry-After', async () => {
    const upstream = vi.fn(async () => nvidiaSuccess());
    const upstash = fakeUpstash({ ttl: 420 });
    const options = baseOptions(upstream, {
      ...UPSTASH,
      rateLimitFetchImpl: upstash.fetchImpl,
      rateLimitMax: 3,
      rateLimitWindowMs: 600000
    });
    for (let i = 0; i < 3; i += 1) {
      expect((await handleAiRequest(post(), options)).status).toBe(200);
    }
    const blocked = await handleAiRequest(post(), options);
    expect(blocked.status).toBe(429);
    expect(blocked.json.code).toBe('RATE_LIMITED');
    expect(blocked.headers['Retry-After']).toBe('420');
    expect(upstream).toHaveBeenCalledTimes(3);
    // Token went only to the Upstash origin, key carries no raw IP.
    const sent = JSON.parse(upstash.calls[0].options.body);
    expect(upstash.calls[0].url).toBe('https://fake-redis.upstash.io');
    expect(upstash.calls[0].options.headers.Authorization).toBe('Bearer test-upstash-token');
    expect(sent[3]).not.toContain('203.0.113.10');
    expect(sent[4]).toBe('600');
  });

  it('falls back to the in-memory limiter when the store is down — still limits', async () => {
    const upstream = vi.fn(async () => nvidiaSuccess());
    const down = vi.fn(async () => {
      throw new Error('connection refused');
    });
    const options = baseOptions(upstream, {
      ...UPSTASH,
      rateLimitFetchImpl: down,
      rateLimitMax: 2,
      rateLimitWindowMs: 60000
    });
    expect((await handleAiRequest(post(), options)).status).toBe(200);
    expect((await handleAiRequest(post(), options)).status).toBe(200);
    const blocked = await handleAiRequest(post(), options);
    expect(blocked.status).toBe(429);
    expect(blocked.headers['Retry-After']).toBe('60');
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('falls back on store HTTP errors and malformed replies', async () => {
    const ip = '203.0.113.99';
    const httpError = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    expect(
      await checkUpstashRateLimit(ip, { url: UPSTASH.upstashUrl, token: 't', fetchImpl: httpError })
    ).toBeNull();
    const malformed = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ result: 'nope' })
    }));
    expect(
      await checkUpstashRateLimit(ip, { url: UPSTASH.upstashUrl, token: 't', fetchImpl: malformed })
    ).toBeNull();
    // Plaintext http to a non-localhost store is refused (token safety).
    expect(
      await checkUpstashRateLimit(ip, {
        url: 'http://fake-redis.example.com',
        token: 't',
        fetchImpl: malformed
      })
    ).toBeNull();
    expect(malformed).toHaveBeenCalledTimes(1);
  });

  it('uses in-memory limiting when Upstash is unset or half-configured', async () => {
    const upstream = vi.fn(async () => nvidiaSuccess());
    for (const extra of [{}, { upstashUrl: UPSTASH.upstashUrl }, { upstashToken: 't' }]) {
      const options = baseOptions(upstream, {
        ...extra,
        rateLimitMax: 1,
        rateLimitWindowMs: 60000
      });
      expect((await handleAiRequest(post(), options)).status).toBe(200);
      expect((await handleAiRequest(post(), options)).status).toBe(429);
    }
    expect(upstream).toHaveBeenCalledTimes(3);
  });
});

describe('adapters wire env vars (Vercel + Netlify twins)', () => {
  function vercelRes() {
    return {
      statusCode: 0,
      body: null,
      sentHeaders: {},
      setHeader(name, value) {
        this.sentHeaders[name] = value;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(obj) {
        this.body = obj;
        return this;
      }
    };
  }

  it('Vercel: AI_TOKEN_SECRET set → token endpoint issues, AI endpoint enforces', async () => {
    process.env.NVIDIA_API_KEY = TEST_KEY;
    process.env.AI_TOKEN_SECRET = TOKEN_SECRET;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => nvidiaSuccess('via adapters'))
    );
    const tokenRes = vercelRes();
    await tokenHandler({ method: 'POST', headers: HEADERS, body: {} }, tokenRes);
    expect(tokenRes.statusCode).toBe(200);
    expect(tokenRes.sentHeaders['Cache-Control']).toBe('no-store');
    const { token } = tokenRes.body;

    const noTokenRes = vercelRes();
    await handler(
      { method: 'POST', headers: HEADERS, body: { task: 'tutor', input: 'hi' } },
      noTokenRes
    );
    expect(noTokenRes.statusCode).toBe(401);

    const okRes = vercelRes();
    await handler(
      {
        method: 'POST',
        headers: { ...HEADERS, 'x-eliteforce-token': token },
        body: { task: 'tutor', input: 'hi' }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.text).toBe('via adapters');
  });

  it('Vercel: no secrets set → token 503s and AI stays open (demo)', async () => {
    process.env.NVIDIA_API_KEY = TEST_KEY;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => nvidiaSuccess('open demo'))
    );
    const tokenRes = vercelRes();
    await tokenHandler({ method: 'POST', headers: HEADERS, body: {} }, tokenRes);
    expect(tokenRes.statusCode).toBe(503);
    expect(tokenRes.body.code).toBe('TOKEN_NOT_CONFIGURED');
    const aiRes = vercelRes();
    await handler(
      { method: 'POST', headers: HEADERS, body: { task: 'tutor', input: 'hi' } },
      aiRes
    );
    expect(aiRes.statusCode).toBe(200);
  });

  it('Netlify twins enforce the same env-gated behaviour', async () => {
    process.env.NVIDIA_API_KEY = TEST_KEY;
    process.env.AI_TOKEN_SECRET = TOKEN_SECRET;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => nvidiaSuccess('via netlify'))
    );
    const headers = {
      host: 'elite-force.netlify.app',
      origin: 'https://elite-force.netlify.app',
      'content-type': 'application/json',
      'x-nf-client-connection-ip': '203.0.113.20'
    };
    const tokenResult = await netlifyTokenHandler({
      httpMethod: 'POST',
      headers,
      body: '{}'
    });
    expect(tokenResult.statusCode).toBe(200);
    expect(tokenResult.headers['Cache-Control']).toBe('no-store');
    const { token } = JSON.parse(tokenResult.body);

    const blocked = await netlifyHandler({
      httpMethod: 'POST',
      headers,
      body: JSON.stringify({ task: 'tutor', input: 'hi' })
    });
    expect(blocked.statusCode).toBe(401);

    const ok = await netlifyHandler({
      httpMethod: 'POST',
      headers: { ...headers, 'x-eliteforce-token': token },
      body: JSON.stringify({ task: 'tutor', input: 'hi' })
    });
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body).text).toBe('via netlify');
  });
});

describe('aiClient app-token flow', () => {
  function jsonResponse(status, body) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  }

  it('fetches a token first, attaches it, and caches it across calls', async () => {
    const seen = [];
    const fetchImpl = vi.fn(async (url, options) => {
      seen.push({ url, headers: options.headers });
      if (url === '/api/token') {
        return jsonResponse(200, {
          ok: true,
          token: 'v1.fake.token',
          expiresAt: Date.now() + 600000,
          expiresInSeconds: 600
        });
      }
      return jsonResponse(200, { ok: true, text: 'answer', model: 'm' });
    });
    const first = await callAi({ task: 'tutor', input: 'hi', fetchImpl });
    const second = await callAi({ task: 'tutor', input: 'hi again', fetchImpl });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(seen.map((call) => call.url)).toEqual(['/api/token', '/api/nvidia', '/api/nvidia']);
    expect(seen[1].headers['X-EliteForce-Token']).toBe('v1.fake.token');
    expect(seen[2].headers['X-EliteForce-Token']).toBe('v1.fake.token');
  });

  it('proceeds without a token when the endpoint says TOKEN_NOT_CONFIGURED', async () => {
    const seen = [];
    const fetchImpl = vi.fn(async (url, options) => {
      seen.push({ url, headers: options.headers });
      if (url === '/api/token') {
        return jsonResponse(503, { ok: false, code: 'TOKEN_NOT_CONFIGURED' });
      }
      return jsonResponse(200, { ok: true, text: 'demo answer', model: 'm' });
    });
    const result = await callAi({ task: 'tutor', input: 'hi', fetchImpl });
    expect(result.ok).toBe(true);
    expect(result.text).toBe('demo answer');
    expect(seen[1].headers).not.toHaveProperty('X-EliteForce-Token');
  });

  it('on 401 refetches the token once and retries the AI call once', async () => {
    let tokenCalls = 0;
    let aiCalls = 0;
    const fetchImpl = vi.fn(async (url, options) => {
      if (url === '/api/token') {
        tokenCalls += 1;
        return jsonResponse(200, {
          ok: true,
          token: `v1.token-${tokenCalls}.sig`,
          expiresAt: Date.now() + 600000,
          expiresInSeconds: 600
        });
      }
      aiCalls += 1;
      if (options.headers['X-EliteForce-Token'] === 'v1.token-1.sig') {
        return jsonResponse(401, { ok: false, code: 'UNAUTHORIZED' });
      }
      return jsonResponse(200, { ok: true, text: 'after refetch', model: 'm' });
    });
    const result = await callAi({ task: 'tutor', input: 'hi', fetchImpl });
    expect(result.ok).toBe(true);
    expect(result.text).toBe('after refetch');
    expect(tokenCalls).toBe(2);
    expect(aiCalls).toBe(2);
  });

  it('surfaces a second 401 honestly instead of looping', async () => {
    let tokenCalls = 0;
    let aiCalls = 0;
    const fetchImpl = vi.fn(async (url) => {
      if (url === '/api/token') {
        tokenCalls += 1;
        return jsonResponse(200, {
          ok: true,
          token: `v1.token-${tokenCalls}.sig`,
          expiresAt: Date.now() + 600000,
          expiresInSeconds: 600
        });
      }
      aiCalls += 1;
      return jsonResponse(401, { ok: false, code: 'UNAUTHORIZED' });
    });
    const result = await callAi({ task: 'tutor', input: 'hi', fetchImpl, backoffMs: 1 });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('UNAUTHORIZED');
    expect(tokenCalls).toBe(2);
    expect(aiCalls).toBe(2);
  });
});

/**
 * Security guards for /api/nvidia (api/nvidia.js core + adapters) and
 * the deploy header configs (vercel.json / netlify.toml), plus static
 * checks that migration 007 carries the RLS fixes it claims.
 *
 * Design under test (see the api/nvidia.js header for the honest
 * limits): the endpoint is unauthenticated because demo mode has no
 * accounts/tokens, so the guards are same-host Origin/Referer +
 * Sec-Fetch-Site, JSON content-type, a body-size cap, a field
 * allowlist, and a best-effort per-IP rate limit. A request WITH
 * headers but no Origin/Referer is rejected (a browser POST from the
 * app always sends Origin); a header-less direct core call is allowed
 * because only in-process callers (tests) can make one — both
 * deployed adapters always forward real headers.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import handler, {
  MAX_BODY_BYTES,
  checkRateLimit,
  clientIpFrom,
  handleAiRequest,
  isSameHostBrowserRequest,
  validateAiRequest
} from '../api/nvidia.js';
import { handler as netlifyHandler } from '../netlify/functions/nvidia.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.NVIDIA_API_KEY;
});

const TEST_KEY = 'test-key-KEYMARKER-1234567890';
const noSleep = () => Promise.resolve();

function nvidiaSuccess(text = 'AI answer here') {
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: text } }] })
  };
}

const SAME_ORIGIN_HEADERS = {
  host: 'eliteforce-three.vercel.app',
  origin: 'https://eliteforce-three.vercel.app',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
  'x-real-ip': '203.0.113.10'
};

function postWith(headers, body = { task: 'tutor', input: 'hi' }) {
  return { method: 'POST', headers, body };
}

describe('same-host origin guard', () => {
  it('rejects a cross-origin browser request without calling upstream', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(
      postWith({ ...SAME_ORIGIN_HEADERS, origin: 'https://evil.example.com' }),
      { apiKey: TEST_KEY, fetchImpl, sleepImpl: noSleep, rateLimitStore: new Map() }
    );
    expect(result.status).toBe(403);
    expect(result.json.code).toBe('FORBIDDEN_ORIGIN');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('allows a same-origin request', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess('same origin ok'));
    const result = await handleAiRequest(postWith(SAME_ORIGIN_HEADERS), {
      apiKey: TEST_KEY,
      fetchImpl,
      sleepImpl: noSleep,
      rateLimitStore: new Map()
    });
    expect(result.status).toBe(200);
    expect(result.json.text).toBe('same origin ok');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('falls back to a same-host Referer when Origin is absent', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const headers = { ...SAME_ORIGIN_HEADERS, referer: 'https://eliteforce-three.vercel.app/#/ai' };
    delete headers.origin;
    const result = await handleAiRequest(postWith(headers), {
      apiKey: TEST_KEY,
      fetchImpl,
      sleepImpl: noSleep,
      rateLimitStore: new Map()
    });
    expect(result.status).toBe(200);
  });

  it('rejects when headers are present but neither Origin nor Referer is', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const headers = { ...SAME_ORIGIN_HEADERS };
    delete headers.origin;
    delete headers['sec-fetch-site'];
    const result = await handleAiRequest(postWith(headers), {
      apiKey: TEST_KEY,
      fetchImpl,
      sleepImpl: noSleep,
      rateLimitStore: new Map()
    });
    expect(result.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects an opaque Origin and a cross-site Sec-Fetch-Site', () => {
    expect(isSameHostBrowserRequest({ ...SAME_ORIGIN_HEADERS, origin: 'null' })).toBe(false);
    expect(
      isSameHostBrowserRequest({ ...SAME_ORIGIN_HEADERS, 'sec-fetch-site': 'cross-site' })
    ).toBe(false);
    expect(isSameHostBrowserRequest({ origin: 'https://x.example.com' })).toBe(false);
  });

  it('still allows a header-less direct core call (tests / in-process only)', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(
      { method: 'POST', body: { task: 'tutor', input: 'hi' } },
      { apiKey: TEST_KEY, fetchImpl, sleepImpl: noSleep, rateLimitStore: new Map() }
    );
    expect(result.status).toBe(200);
  });
});

describe('content-type, body-size and field guards', () => {
  it('rejects a non-JSON content type with 415', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(
      postWith({ ...SAME_ORIGIN_HEADERS, 'content-type': 'text/plain' }),
      { apiKey: TEST_KEY, fetchImpl, sleepImpl: noSleep, rateLimitStore: new Map() }
    );
    expect(result.status).toBe(415);
    expect(result.json.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('accepts application/json with a charset parameter', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(
      postWith({ ...SAME_ORIGIN_HEADERS, 'content-type': 'application/json; charset=utf-8' }),
      { apiKey: TEST_KEY, fetchImpl, sleepImpl: noSleep, rateLimitStore: new Map() }
    );
    expect(result.status).toBe(200);
  });

  it('rejects an oversized raw body with 413 before parsing', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const raw = JSON.stringify({ task: 'tutor', input: 'x'.repeat(MAX_BODY_BYTES) });
    const result = await handleAiRequest(postWith(SAME_ORIGIN_HEADERS, raw), {
      apiKey: TEST_KEY,
      fetchImpl,
      sleepImpl: noSleep,
      rateLimitStore: new Map()
    });
    expect(result.status).toBe(413);
    expect(result.json.code).toBe('PAYLOAD_TOO_LARGE');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects an oversized parsed body too', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(
      postWith(SAME_ORIGIN_HEADERS, { task: 'tutor', input: 'x'.repeat(MAX_BODY_BYTES) }),
      { apiKey: TEST_KEY, fetchImpl, sleepImpl: noSleep, rateLimitStore: new Map() }
    );
    expect(result.status).toBe(413);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('rejects unexpected fields instead of ignoring them', async () => {
    expect(validateAiRequest({ task: 'tutor', input: 'hi', model: 'other/model' }).ok).toBe(false);
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const result = await handleAiRequest(
      postWith(SAME_ORIGIN_HEADERS, { task: 'tutor', input: 'hi', apiKey: 'smuggled' }),
      { apiKey: TEST_KEY, fetchImpl, sleepImpl: noSleep, rateLimitStore: new Map() }
    );
    expect(result.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('per-IP rate limit', () => {
  it('trips after N requests and 429s without calling upstream', async () => {
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    const store = new Map();
    const options = {
      apiKey: TEST_KEY,
      fetchImpl,
      sleepImpl: noSleep,
      rateLimitStore: store,
      rateLimitMax: 3,
      rateLimitWindowMs: 60000,
      now: 1000000
    };
    for (let i = 0; i < 3; i += 1) {
      const ok = await handleAiRequest(postWith(SAME_ORIGIN_HEADERS), options);
      expect(ok.status).toBe(200);
    }
    const blocked = await handleAiRequest(postWith(SAME_ORIGIN_HEADERS), options);
    expect(blocked.status).toBe(429);
    expect(blocked.json.code).toBe('RATE_LIMITED');
    expect(blocked.headers['Retry-After']).toBe('60');
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('counts per IP and frees the bucket after the window', async () => {
    const store = new Map();
    const base = { max: 1, windowMs: 1000, store };
    expect(checkRateLimit('203.0.113.1', { ...base, now: 5000 }).allowed).toBe(true);
    expect(checkRateLimit('203.0.113.1', { ...base, now: 5100 }).allowed).toBe(false);
    expect(checkRateLimit('203.0.113.2', { ...base, now: 5100 }).allowed).toBe(true);
    expect(checkRateLimit('203.0.113.1', { ...base, now: 6001 }).allowed).toBe(true);
  });

  it('prefers platform IP headers over spoofable x-forwarded-for', () => {
    expect(
      clientIpFrom({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '198.51.100.1' }, undefined)
    ).toBe('203.0.113.9');
    expect(clientIpFrom({ 'x-nf-client-connection-ip': '203.0.113.8' }, undefined)).toBe(
      '203.0.113.8'
    );
    expect(clientIpFrom({ 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }, undefined)).toBe(
      '198.51.100.1'
    );
    expect(clientIpFrom({ 'x-real-ip': 'not an ip!' }, undefined)).toBe('unknown');
    expect(clientIpFrom(undefined, '2001:db8::1')).toBe('2001:db8::1');
  });
});

describe('adapters forward headers and set no-store', () => {
  it('Vercel adapter rejects cross-origin and sets security headers', async () => {
    process.env.NVIDIA_API_KEY = TEST_KEY;
    const fetchImpl = vi.fn(async () => nvidiaSuccess());
    vi.stubGlobal('fetch', fetchImpl);
    const sent = {};
    const res = {
      statusCode: 0,
      body: null,
      setHeader(name, value) {
        sent[name] = value;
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
    await handler(
      {
        method: 'POST',
        headers: { ...SAME_ORIGIN_HEADERS, origin: 'https://evil.example.com' },
        body: { task: 'tutor', input: 'hi' }
      },
      res
    );
    expect(res.statusCode).toBe(403);
    expect(sent['Cache-Control']).toBe('no-store');
    expect(sent['X-Content-Type-Options']).toBe('nosniff');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('Netlify adapter applies the same guards and headers', async () => {
    process.env.NVIDIA_API_KEY = TEST_KEY;
    const fetchImpl = vi.fn(async () => nvidiaSuccess('via netlify'));
    vi.stubGlobal('fetch', fetchImpl);
    const event = {
      httpMethod: 'POST',
      headers: {
        host: 'elite-force.netlify.app',
        origin: 'https://elite-force.netlify.app',
        'content-type': 'application/json',
        'x-nf-client-connection-ip': '203.0.113.20'
      },
      body: JSON.stringify({ task: 'tutor', input: 'hi' })
    };
    const ok = await netlifyHandler(event);
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body).text).toBe('via netlify');
    expect(ok.headers['Cache-Control']).toBe('no-store');
    expect(ok.headers['X-Content-Type-Options']).toBe('nosniff');

    const blocked = await netlifyHandler({
      ...event,
      headers: { ...event.headers, origin: 'https://evil.example.com' }
    });
    expect(blocked.statusCode).toBe(403);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('deploy header configs', () => {
  const root = join(process.cwd());
  const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  const netlifyToml = readFileSync(join(root, 'netlify.toml'), 'utf8');

  function vercelHeaders() {
    const entry = vercel.headers.find((h) => h.source === '/(.*)');
    expect(entry).toBeTruthy();
    return Object.fromEntries(entry.headers.map((h) => [h.key, h.value]));
  }

  function netlifyHeaders() {
    const map = {};
    for (const line of netlifyToml.split('\n')) {
      const match = line.match(/^\s+([A-Za-z-]+)\s*=\s*"([^"]*)"\s*$/);
      if (match && match[1].includes('-')) map[match[1]] = match[2];
    }
    return map;
  }

  it('vercel.json and netlify.toml carry identical security headers', () => {
    expect(netlifyHeaders()).toEqual(vercelHeaders());
  });

  it('CSP is strict where the app allows it', () => {
    const csp = vercelHeaders()['Content-Security-Policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    const scriptSrc = csp.split(';').find((part) => part.trim().startsWith('script-src'));
    expect(scriptSrc).not.toContain('unsafe-inline');
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://fonts.googleapis.com');
    expect(csp).toContain('https://fonts.gstatic.com');
    expect(csp).toContain('https://*.supabase.co');
    expect(csp).toContain('wss://*.supabase.co');
  });

  it('sets nosniff, frame denial, referrer and permissions policies', () => {
    const headers = vercelHeaders();
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['Permissions-Policy']).toContain('geolocation=()');
    expect(headers['Strict-Transport-Security']).toContain('max-age=31536000');
  });

  it('netlify.toml builds dist, serves functions and rewrites /api/nvidia', () => {
    expect(netlifyToml).toContain('publish = "dist"');
    expect(netlifyToml).toContain('functions = "netlify/functions"');
    expect(netlifyToml).toContain('from = "/api/nvidia"');
    expect(netlifyToml).toContain('to = "/.netlify/functions/nvidia"');
  });
});

describe('migration 007 carries the RLS fixes', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase/migrations/007_security_hardening.sql'),
    'utf8'
  );

  it('checks the teacher role and makes teacher_assignments admin-written', () => {
    expect(sql).toContain('current_user_is_teacher()');
    expect(sql).toContain('teacher_can_access_student(student_id)');
    expect(sql).toContain('"teacher_assignments_teacher_read_own"');
    expect(sql).not.toMatch(/create policy[^;]*on public\.teacher_assignments[^;]*for insert/);
    expect(sql).toContain('revoke insert, update on public.teacher_assignments');
  });

  it('freezes profiles identity columns and revokes anon entirely', () => {
    expect(sql).toContain('grant update (display_name, updated_at) on public.profiles');
    expect(sql).toMatch(/revoke all on table[\s\S]*from anon;/);
    expect(sql).toContain('revoke truncate, references, trigger');
    // FORCE RLS is deliberately absent: it would break admin SQL.
    expect(sql).not.toMatch(/^\s*alter table .* force row level security/m);
  });
});

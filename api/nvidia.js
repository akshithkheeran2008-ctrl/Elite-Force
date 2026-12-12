/*
 * A hidden blessing over this security boundary — server-side only, never rendered.
 *
 * ॐ भूर्भुवः स्वः
 * तत्सवितुर्वरेण्यं
 * भर्गो देवस्य धीमहि
 * धियो यो नः प्रचोदयात्॥
 */

/**
 * @file api/nvidia.js
 * Vercel serverless proxy for NVIDIA Nemotron — Elite Force AI backend.
 *
 * SECURITY: the NVIDIA API key lives server-side ONLY, in the
 * `NVIDIA_API_KEY` environment variable (set in the Vercel dashboard,
 * never in the repo, never with a VITE_ prefix). It is never sent to
 * the browser, never logged, and never echoed back in a response.
 * The browser calls only this same-origin endpoint — see
 * src/services/aiClient.js, which never talks to NVIDIA directly.
 *
 * The provider is NVIDIA's NIM API, which speaks the OpenAI chat
 * completions format: POST /v1/chat/completions with a Bearer key.
 * The transport-agnostic core is `handleAiRequest()` (pure inputs in,
 * `{ status, json }` out). The default export below is the thin Vercel
 * adapter for it, and netlify/functions/nvidia.js is the thin Netlify
 * adapter for the same core — so both hosts share one validation and
 * upstream implementation instead of two copies.
 *
 * Shape note (follows the sibling AURA project's api/gemini.js, which
 * this file replaces): server env only, input validated server-side,
 * structured JSON out, no raw upstream errors returned verbatim.
 *
 * Quota note: a 429 from NVIDIA is NEVER retried, in either layer.
 * Retrying a rate limit immediately only burns more of the allowance —
 * with the previous Gemini key one question could cost 4 requests
 * (client retry x server retry). A quota error gets its own code
 * (QUOTA_EXCEEDED) so the UI can say the limit is used up, plainly.
 *
 * Abuse guards (and their honest limits): by DEFAULT this endpoint
 * is UNAUTHENTICATED — demo mode has no real accounts (the demo
 * sign-in accepts any something@something with any password and
 * issues no token), so there is no credential the browser could
 * present here. Anyone who finds the URL can therefore ask it
 * questions and burn NVIDIA quota; no header check can change that,
 * because a non-browser client can forge Origin/Referer trivially.
 * What the guards below DO buy:
 *   - Origin/Referer same-host + Sec-Fetch-Site checks stop other
 *     WEBSITES from spending the quota from their visitors' browsers
 *     (the realistic drive-by abuse), and stop naive scripts that do
 *     not bother forging headers.
 *   - Content-Type, body-size and field allowlist checks reject junk
 *     before it costs an upstream call.
 *   - A per-IP rate limit slows a single source down. By default it
 *     is an in-memory counter: on serverless each warm instance has
 *     its own, instances are recycled, and a distributed caller
 *     rotates IPs — so it is best-effort friction, NOT a quota
 *     guarantee.
 *
 * Optional hardening, both INERT unless configured (demo behaviour
 * is byte-identical when the env vars are unset):
 *   - SUPABASE_JWT_SECRET set: every request must carry
 *     `Authorization: Bearer <Supabase access token>`; the HS256
 *     signature, expiry and audience are verified server-side
 *     before anything upstream is spent. Only enable this once the
 *     browser actually sends its Supabase access token — demo mode
 *     has none, so enabling it first would break demo AI with 401s.
 *     HS256 shared-secret note: this covers the legacy Supabase
 *     setup where access tokens are signed with the project's JWT
 *     secret. Newer Supabase projects may sign with asymmetric keys
 *     (ES256/RS256, verified against the project JWKS) — those
 *     tokens will NOT verify here and need a JWKS verifier instead;
 *     this code deliberately does not pretend otherwise.
 *   - UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN set: the
 *     per-IP limit becomes a shared fixed window in Upstash Redis
 *     (same 60 / 10 min), so all serverless instances count
 *     together. On any store error/timeout it falls back to the
 *     in-memory limiter — fail-open to local limiting, never to
 *     unlimited.
 *   - AI_TOKEN_SECRET set: the server issues short-lived (10 min)
 *     HMAC-signed app tokens from /api/token (api/token.js, same
 *     origin guards + rate-limited issuance) and this endpoint
 *     requires one in the X-EliteForce-Token header. This works in
 *     demo mode today because it needs no user account — but be
 *     honest about what it proves: the request came through our app
 *     recently and issuance was rate-limited. It is NOT user
 *     authentication; anyone can load the app and be issued a token.
 *     What it stops is direct scripted calls that never touch the
 *     app, and it gives issuance a choke point to limit. When both
 *     AI_TOKEN_SECRET and SUPABASE_JWT_SECRET are set, EITHER valid
 *     credential passes (the browser sends the app token; a future
 *     connected-mode client may send its Supabase JWT instead).
 * See SUPABASE_SETUP.md section 8.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** AI tasks the frontend may ask for. Must stay in sync with aiPrompts.js. */
export const AI_TASKS = ['mistake-analysis', 'question-solve', 'tutor', 'study-plan'];

/** Longest prompt the server accepts (characters, after sanitising). */
export const MAX_INPUT_CHARS = 4000;

/** NVIDIA NIM chat completions endpoint (OpenAI-compatible). */
export const NVIDIA_API_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';

/** Fallback model when NVIDIA_MODEL is unset. */
export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-bolt-e4b';

/** Upstream call budget (ms). Matches the frontend client's timeout. */
export const UPSTREAM_TIMEOUT_MS = 30000;

/** Backoff between the single retry on a retryable upstream failure (ms). */
export const RETRY_BACKOFF_MS = 500;

/**
 * Largest request body accepted (bytes, UTF-8). The legitimate body is
 * `{ task, input }` with input capped at MAX_INPUT_CHARS, so 16 KiB is
 * generous headroom for multi-byte text while still rejecting payload
 * dumps before JSON parsing / upstream.
 */
export const MAX_BODY_BYTES = 16384;

/** Fields a request body may carry. Anything else is rejected. */
export const AI_REQUEST_FIELDS = ['task', 'input', 'prompt'];

/**
 * Per-IP rate limit: at most this many upstream-bound requests per
 * window, per warm serverless instance (best-effort — see header).
 * Sized for a classroom behind one NAT address using the solver /
 * tutor / planner, not for a single heavy user.
 */
export const RATE_LIMIT_MAX_REQUESTS = 60;

/** Rate-limit window (ms). */
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

/** Bound on tracked IPs, so the counter map itself cannot grow forever. */
const RATE_LIMIT_MAX_TRACKED_IPS = 5000;

/**
 * Clock-skew tolerance (seconds) when checking JWT exp/nbf/iat, so a
 * token minted on a slightly-ahead clock is not rejected at the
 * boundary. Small on purpose: it extends an expired token's life by
 * at most this much.
 */
export const JWT_CLOCK_SKEW_SECONDS = 30;

/** Longest Authorization bearer token accepted (characters). */
const MAX_JWT_CHARS = 8192;

/** App-token lifetime (seconds): short, refreshed by the client. */
export const AI_TOKEN_TTL_SECONDS = 600;

/** Shortest AI_TOKEN_SECRET accepted; shorter counts as unset. */
const AI_TOKEN_SECRET_MIN_CHARS = 16;

/** Header carrying the server-issued app token. */
export const AI_TOKEN_HEADER = 'x-eliteforce-token';

/** Upstash REST call budget (ms); past it, fall back to in-memory. */
export const UPSTASH_TIMEOUT_MS = 2000;

/** @param {number} ms @returns {Promise<void>} */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Strip control characters, keeping tab (0x09) and newline (0x0A).
 * Written as a char-code scan (not a regex) so the intent is explicit.
 * @param {string} value
 * @returns {string}
 */
function stripControlChars(value) {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    const isControl =
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f;
    if (!isControl) out += ch;
  }
  return out;
}

/**
 * Strip control characters (keeping tab and newline) and cap length.
 * Never logs or returns the raw value.
 * @param {unknown} value
 * @param {number} [maxLength]
 * @returns {string}
 */
export function sanitizeInput(value, maxLength = MAX_INPUT_CHARS) {
  if (typeof value !== 'string') return '';
  return stripControlChars(value).trim().slice(0, maxLength);
}

/**
 * Validate a parsed request body. Pure function — no env, no I/O — so
 * it is unit-testable without a server runtime.
 * Accepts `input` (preferred) or `prompt` (alias) as the prompt text.
 * @param {unknown} body
 * @returns {{ ok: true, task: string, input: string } | { ok: false, code: string, error: string }}
 */
export function validateAiRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, code: 'INVALID_INPUT', error: 'Request body must be a JSON object.' };
  }
  const record = /** @type {Record<string, unknown>} */ (body);
  // Field allowlist: the client sends exactly { task, input } (prompt
  // is the documented alias). Extra fields are rejected rather than
  // ignored, so nothing smuggled alongside (a model override, a key,
  // a second prompt) can ever be mistaken for supported input.
  for (const key of Object.keys(record)) {
    if (!AI_REQUEST_FIELDS.includes(key)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `Unexpected field: ${key.slice(0, 40)}.`
      };
    }
  }
  const task = record.task;
  if (typeof task !== 'string' || !AI_TASKS.includes(task)) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: `task must be one of: ${AI_TASKS.join(', ')}.`
    };
  }
  const rawInput = record.input !== undefined ? record.input : record.prompt;
  const input = sanitizeInput(rawInput);
  if (!input) {
    return { ok: false, code: 'INVALID_INPUT', error: 'input must be a non-empty string.' };
  }
  return { ok: true, task, input };
}

/**
 * Resolve the model name from env. NVIDIA model ids look like
 * `vendor/model-name`, and the model travels in the JSON body (never
 * in a URL), so a slash is fine — only shape is checked: letters,
 * digits, `.`, `-`, `_`, `/`, 1–128 chars, no whitespace.
 * @param {unknown} value
 * @returns {string}
 */
function resolveModel(value) {
  if (typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,127}$/.test(value)) {
    return value;
  }
  return DEFAULT_NVIDIA_MODEL;
}

/**
 * One attempt against the NVIDIA NIM chat completions endpoint.
 * Returns a tagged result so the caller can decide whether a retry
 * is allowed.
 * @param {string} prompt
 * @param {{ apiKey: string, model: string, fetchImpl?: typeof fetch, timeoutMs?: number }} opts
 * @returns {Promise<{ retryable: boolean, result: { ok: boolean, text?: string, model?: string, usage?: object, error?: string, code?: string, status?: number } }>}
 */
async function attemptNvidiaCall(prompt, opts) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    const res = await opts.fetchImpl(NVIDIA_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: opts.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
        // 1200 is plenty: Bolt is a non-reasoning model (0 reasoning
        // tokens on the test question), so the whole budget goes to
        // the answer. The previous default, nemotron-3.5-lightning,
        // reasons ~2,100 tokens before answering — at max_tokens 1200
        // it ran out mid-thought (finish_reason "length", empty
        // content), and at 4096 it answered but took ~26s, past the
        // 30s timeouts. Bolt answers the same question in ~2s.
        max_tokens: 1200
      })
    });
    /** @type {any} */
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      if (res.status === 429) {
        // A 429 is NEVER retried: retrying a rate limit immediately
        // only burns more of the allowance. A quota error gets its
        // own code so the UI can say the limit is used up, plainly.
        const upstreamMessage = typeof data?.error?.message === 'string' ? data.error.message : '';
        const quotaExceeded = /quota/i.test(upstreamMessage);
        return {
          retryable: false,
          result: {
            ok: false,
            error: quotaExceeded
              ? 'The AI free limit is used up for now.'
              : 'Upstream rate limit reached.',
            code: quotaExceeded ? 'QUOTA_EXCEEDED' : 'RATE_LIMITED',
            status: 429
          }
        };
      }
      if (res.status >= 500) {
        return {
          retryable: true,
          result: {
            ok: false,
            error: 'Upstream service failed.',
            code: 'UPSTREAM_ERROR',
            status: 502
          }
        };
      }
      // 4xx (other than 429) is our request's fault: never retry, and
      // never forward the upstream body verbatim.
      return {
        retryable: false,
        result: {
          ok: false,
          error: 'Upstream request was rejected.',
          code: 'UPSTREAM_ERROR',
          status: 502
        }
      };
    }
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) {
      return {
        retryable: false,
        result: {
          ok: false,
          error: 'Upstream returned an empty response.',
          code: 'UPSTREAM_ERROR',
          status: 502
        }
      };
    }
    const usageMeta = data?.usage;
    const result = { ok: true, text: text.trim().slice(0, 8000), model: opts.model };
    if (usageMeta && typeof usageMeta === 'object') {
      const usage = {};
      for (const key of ['prompt_tokens', 'completion_tokens', 'total_tokens']) {
        const value = usageMeta[key];
        if (typeof value === 'number') usage[key] = value;
      }
      if (Object.keys(usage).length > 0) result.usage = usage;
    }
    return { retryable: false, result };
  } catch (err) {
    if (
      err &&
      typeof err === 'object' &&
      /** @type {{ name?: unknown }} */ (err).name === 'AbortError'
    ) {
      return {
        retryable: false,
        result: { ok: false, error: 'Upstream request timed out.', code: 'TIMEOUT', status: 504 }
      };
    }
    // Network failure: retryable once.
    return {
      retryable: true,
      result: {
        ok: false,
        error: 'Could not reach the upstream service.',
        code: 'UPSTREAM_ERROR',
        status: 502
      }
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Call NVIDIA with one retry on 5xx / network failure only. A 429
 * is never retried: retrying a rate limit immediately only burns more
 * of the allowance, and a quota error means the limit is used up, not
 * that a retry will succeed. Never retries on other 4xx, and never
 * retries a timeout.
 * @param {string} prompt
 * @param {{ apiKey: string, model: string, fetchImpl?: typeof fetch, timeoutMs?: number, backoffMs?: number, sleepImpl?: (ms: number) => Promise<void> }} [opts]
 * @returns {Promise<{ ok: boolean, text?: string, model?: string, usage?: object, error?: string, code?: string, status?: number }>}
 */
export async function callNvidiaUpstream(prompt, opts) {
  const apiKey = opts?.apiKey ?? '';
  const model = resolveModel(opts?.model);
  const fetchImpl = opts?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = opts?.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const backoffMs = opts?.backoffMs ?? RETRY_BACKOFF_MS;
  const sleepImpl = opts?.sleepImpl ?? sleep;
  /** @type {ReturnType<typeof attemptNvidiaCall> extends Promise<infer T> ? T : never} */
  let last = {
    retryable: false,
    result: { ok: false, error: 'Upstream request failed.', code: 'UPSTREAM_ERROR', status: 502 }
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    last = await attemptNvidiaCall(prompt, { apiKey, model, fetchImpl, timeoutMs });
    if (!last.retryable || attempt === 1) return last.result;
    await sleepImpl(backoffMs);
  }
  return last.result;
}

/**
 * Read one header (case-insensitive) from a plain headers object.
 * Values may be strings or string arrays (Node joins some headers).
 * @param {Record<string, unknown>} headers
 * @param {string} name lower-case header name
 * @returns {string} '' when absent
 */
function headerValue(headers, name) {
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) {
      const value = headers[key];
      if (typeof value === 'string') return value.trim();
      if (Array.isArray(value) && typeof value[0] === 'string') return value[0].trim();
      return '';
    }
  }
  return '';
}

/**
 * Host part of an Origin/Referer URL, lower-cased, or '' when the
 * value is missing or unparseable. 'null' (sandboxed/opaque origin)
 * deliberately yields '' so it never matches a real host.
 * @param {string} value
 * @returns {string}
 */
function hostOfUrl(value) {
  if (!value || value === 'null') return '';
  try {
    return new URL(value).host.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * Same-host browser check. The only legitimate caller is this app's
 * own page (src/services/aiClient.js fetches same-origin
 * /api/nvidia), and browsers always send Origin on a POST fetch, so:
 *   - Sec-Fetch-Site: cross-site is rejected outright (the browser
 *     sets it and page script cannot forge it);
 *   - Origin, when present, must name this request's Host;
 *   - with no Origin, Referer must name this Host;
 *   - with neither, the request is rejected — a real browser POST
 *     from the app always carries at least Origin, so absence means
 *     a non-browser caller (which could forge the headers anyway;
 *     this is friction against drive-by abuse, not authentication —
 *     see the file header).
 * @param {Record<string, unknown>} headers
 * @returns {boolean}
 */
export function isSameHostBrowserRequest(headers) {
  const fetchSite = headerValue(headers, 'sec-fetch-site').toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const host = headerValue(headers, 'host').toLowerCase();
  if (!host) return false;
  const origin = headerValue(headers, 'origin');
  if (origin) return hostOfUrl(origin) === host;
  const referer = headerValue(headers, 'referer') || headerValue(headers, 'referrer');
  if (referer) return hostOfUrl(referer) === host;
  return false;
}

/**
 * Best available client IP for rate limiting. Platform-set headers
 * first (Vercel's x-real-ip, Netlify's x-nf-client-connection-ip —
 * the platforms overwrite these, so a caller cannot spoof them),
 * then the first x-forwarded-for entry (spoofable in general, hence
 * last), then the socket address the adapter may pass as
 * request.ip. The result is only a rate-limit bucket key: a wrong
 * value weakens the limit, it never grants anything.
 * @param {Record<string, unknown> | undefined} headers
 * @param {unknown} fallbackIp
 * @returns {string}
 */
export function clientIpFrom(headers, fallbackIp) {
  const candidates = [];
  if (headers && typeof headers === 'object') {
    candidates.push(headerValue(headers, 'x-real-ip'));
    candidates.push(headerValue(headers, 'x-nf-client-connection-ip'));
    candidates.push(headerValue(headers, 'x-forwarded-for').split(',')[0] ?? '');
  }
  if (typeof fallbackIp === 'string') candidates.push(fallbackIp);
  for (const candidate of candidates) {
    const ip = candidate.trim().toLowerCase().slice(0, 64);
    // IPv4 or IPv6 (with optional zone); nothing with spaces/slashes.
    const looksLikeIpv4 = /^[0-9]{1,3}(\.[0-9]{1,3}){3}$/.test(ip);
    const looksLikeIpv6 = ip.includes(':') && /^[0-9a-f:]+(%[0-9a-z]+)?$/.test(ip);
    if (looksLikeIpv4 || looksLikeIpv6) return ip;
  }
  return 'unknown';
}

/**
 * Shared per-instance rate-limit counters: ip -> request timestamps
 * (ms) inside the current window. Module scope, so a warm serverless
 * instance keeps counting across requests; a cold start resets it.
 * That is the honest limit of in-memory limiting on serverless.
 * @type {Map<string, number[]>}
 */
const rateLimitBuckets = new Map();

/**
 * Record one upstream-bound request for `ip` and report whether it is
 * within the limit. Sliding window over stored timestamps; expired
 * entries are pruned on access and the map is size-bounded.
 * @param {string} ip
 * @param {{ max?: number, windowMs?: number, now?: number, store?: Map<string, number[]> }} [opts]
 * @returns {{ allowed: boolean, retryAfterSeconds: number }}
 */
export function checkRateLimit(ip, opts = {}) {
  const max = opts.max ?? RATE_LIMIT_MAX_REQUESTS;
  const windowMs = opts.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const now = opts.now ?? Date.now();
  const store = opts.store ?? rateLimitBuckets;
  const cutoff = now - windowMs;
  const recent = (store.get(ip) ?? []).filter((t) => t > cutoff);
  if (recent.length >= max) {
    store.set(ip, recent);
    const retryAfterMs = recent[0] + windowMs - now;
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
  }
  recent.push(now);
  store.set(ip, recent);
  if (store.size > RATE_LIMIT_MAX_TRACKED_IPS) {
    // Evict the least-recently-inserted buckets (Map iteration order).
    for (const key of store.keys()) {
      if (store.size <= RATE_LIMIT_MAX_TRACKED_IPS) break;
      if (key !== ip) store.delete(key);
    }
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/**
 * Decode one base64url JWT segment to a JSON object, or null.
 * Charset is checked first so Node's lenient base64 decoder cannot
 * silently ignore junk characters inside a segment.
 * @param {string} segment
 * @returns {Record<string, unknown> | null}
 */
function decodeJwtJsonSegment(segment) {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return /** @type {Record<string, unknown>} */ (parsed);
  } catch {
    return null;
  }
}

/**
 * Verify a Supabase access token signed HS256 with the project's JWT
 * secret (the legacy/shared-secret setup — newer projects may use
 * asymmetric signing keys verified via JWKS, which this deliberately
 * does not handle; see the file header). Returns only a boolean:
 * callers must not learn, log, or return WHICH check failed, and the
 * token/secret are never logged.
 *
 * Checks: three base64url segments; header alg pinned to HS256
 * (`none` and every other alg rejected before any signature work, so
 * alg-confusion cannot downgrade verification); typ, when present,
 * is JWT; HMAC-SHA256 signature compared with timingSafeEqual; exp
 * present and not passed (JWT_CLOCK_SKEW_SECONDS tolerance); nbf/iat,
 * when present, not in the future beyond the same tolerance; aud is
 * exactly 'authenticated' (Supabase's audience for a signed-in user
 * access token — this also rejects the anon/service_role API-key
 * JWTs, whose aud differs); role, when present, is 'authenticated';
 * sub is a non-empty string.
 * @param {unknown} token
 * @param {unknown} secret SUPABASE_JWT_SECRET value
 * @param {{ nowSeconds?: number }} [opts]
 * @returns {boolean}
 */
export function verifySupabaseJwt(token, secret, opts = {}) {
  if (typeof token !== 'string' || !token || token.length > MAX_JWT_CHARS) return false;
  if (typeof secret !== 'string' || !secret) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [headerSegment, payloadSegment, signatureSegment] = parts;
  if (!headerSegment || !payloadSegment || !signatureSegment) return false;
  const header = decodeJwtJsonSegment(headerSegment);
  if (!header || header.alg !== 'HS256') return false;
  if (header.typ !== undefined && header.typ !== 'JWT') return false;
  if (!/^[A-Za-z0-9_-]+$/.test(signatureSegment)) return false;
  const presented = Buffer.from(signatureSegment, 'base64url');
  const expected = createHmac('sha256', secret)
    .update(`${headerSegment}.${payloadSegment}`)
    .digest();
  // Length check first: timingSafeEqual throws on unequal lengths,
  // and an HS256 signature is always 32 bytes.
  if (presented.length !== expected.length) return false;
  if (!timingSafeEqual(presented, expected)) return false;
  // Claims are only trusted after the signature verifies.
  const payload = decodeJwtJsonSegment(payloadSegment);
  if (!payload) return false;
  const nowSeconds = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const skew = JWT_CLOCK_SKEW_SECONDS;
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return false;
  if (nowSeconds > payload.exp + skew) return false;
  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf)) return false;
    if (nowSeconds + skew < payload.nbf) return false;
  }
  if (payload.iat !== undefined) {
    if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat)) return false;
    if (payload.iat > nowSeconds + skew) return false;
  }
  if (payload.aud !== 'authenticated') return false;
  if (payload.role !== undefined && payload.role !== 'authenticated') return false;
  if (typeof payload.sub !== 'string' || !payload.sub) return false;
  return true;
}

/**
 * Extract the bearer token from an Authorization header value, or ''
 * when absent/malformed. The scheme is case-insensitive (RFC 9110);
 * exactly one token, no embedded whitespace.
 * @param {string} value
 * @returns {string}
 */
function bearerTokenFrom(value) {
  const match = /^Bearer[ \t]+([^ \t]+)$/i.exec(value);
  return match ? match[1] : '';
}

/**
 * Resolve the app-token secret: a string of at least
 * AI_TOKEN_SECRET_MIN_CHARS, else '' (treated as unset everywhere,
 * so a too-short secret can never issue weak tokens while the AI
 * endpoint demands them — both sides agree it is unconfigured).
 * @param {unknown} value
 * @returns {string}
 */
function resolveTokenSecret(value) {
  return typeof value === 'string' && value.trim().length >= AI_TOKEN_SECRET_MIN_CHARS
    ? value.trim()
    : '';
}

/**
 * Issue a short-lived server-signed app token:
 * `v1.<base64url {iat, exp, nonce}>.<base64url HMAC-SHA256>`.
 * The payload carries no identity — this proves only that the
 * request came through our app recently (issuance is origin-guarded
 * and rate-limited); it is NOT user authentication. The secret is
 * server-side only and never logged or returned.
 * @param {string} secret AI_TOKEN_SECRET value
 * @param {{ nowSeconds?: number, ttlSeconds?: number, nonce?: string }} [opts]
 * @returns {{ token: string, expiresAt: number, expiresInSeconds: number } | null}
 *   null when the secret is unset/too short; expiresAt is epoch ms.
 */
export function issueAiToken(secret, opts = {}) {
  const resolved = resolveTokenSecret(secret);
  if (!resolved) return null;
  const nowSeconds = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttlSeconds = opts.ttlSeconds ?? AI_TOKEN_TTL_SECONDS;
  const payload = {
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    nonce: opts.nonce ?? randomBytes(16).toString('base64url')
  };
  const payloadSegment = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', resolved).update(`v1.${payloadSegment}`).digest();
  return {
    token: `v1.${payloadSegment}.${signature.toString('base64url')}`,
    expiresAt: payload.exp * 1000,
    expiresInSeconds: ttlSeconds
  };
}

/**
 * Verify an app token from issueAiToken: exact `v1.` shape, HMAC
 * compared with timingSafeEqual, exp in the future (same small
 * clock-skew tolerance as the JWT path), iat not in the future,
 * nonce present. Boolean only — never reveals which check failed,
 * never logs the token or secret. Tampered or expired tokens fail.
 * @param {unknown} token
 * @param {unknown} secret AI_TOKEN_SECRET value
 * @param {{ nowSeconds?: number }} [opts]
 * @returns {boolean}
 */
export function verifyAiToken(token, secret, opts = {}) {
  const resolved = resolveTokenSecret(secret);
  if (!resolved) return false;
  if (typeof token !== 'string' || !token || token.length > 1024) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const [, payloadSegment, signatureSegment] = parts;
  if (!payloadSegment || !signatureSegment) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(signatureSegment)) return false;
  const presented = Buffer.from(signatureSegment, 'base64url');
  const expected = createHmac('sha256', resolved).update(`v1.${payloadSegment}`).digest();
  if (presented.length !== expected.length) return false;
  if (!timingSafeEqual(presented, expected)) return false;
  const payload = decodeJwtJsonSegment(payloadSegment);
  if (!payload) return false;
  const nowSeconds = opts.nowSeconds ?? Math.floor(Date.now() / 1000);
  const skew = JWT_CLOCK_SKEW_SECONDS;
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return false;
  if (nowSeconds > payload.exp + skew) return false;
  if (typeof payload.iat !== 'number' || !Number.isFinite(payload.iat)) return false;
  if (payload.iat > nowSeconds + skew) return false;
  if (typeof payload.nonce !== 'string' || !payload.nonce) return false;
  return true;
}

/**
 * Fixed-window script run atomically in Redis via EVAL: INCR the
 * bucket, set its expiry on the first hit (or repair a bucket that
 * somehow lost its TTL, so a key can never count forever), and
 * return { count, ttlSeconds }. Blocked requests still increment
 * (standard fixed window) but never extend the window.
 */
const UPSTASH_RATE_LIMIT_SCRIPT = [
  "local count = redis.call('INCR', KEYS[1])",
  "local ttl = redis.call('TTL', KEYS[1])",
  'if count == 1 or ttl < 0 then',
  "  redis.call('EXPIRE', KEYS[1], ARGV[1])",
  '  ttl = tonumber(ARGV[1])',
  'end',
  'return { count, ttl }'
].join('\n');

/**
 * Distributed per-IP rate limit via the Upstash Redis REST API: one
 * EVAL (INCR + EXPIRE on first hit) against a fixed window with the
 * same limit/window as the in-memory limiter. The bucket key carries
 * a SHA-256 of the IP, never the raw address, so the shared store
 * does not accumulate client IPs. The REST token travels only in the
 * Authorization header to the configured https origin and is never
 * logged or returned.
 *
 * Returns null on ANY failure (unconfigured, non-https URL, store
 * error, timeout, malformed reply) — the caller then falls back to
 * the in-memory limiter: fail-open to local limiting, NEVER to
 * unlimited.
 * @param {string} ip
 * @param {{ url?: string, token?: string, max?: number, windowMs?: number, fetchImpl?: typeof fetch, timeoutMs?: number, namespace?: string }} opts
 * @returns {Promise<{ allowed: boolean, retryAfterSeconds: number } | null>}
 */
export async function checkUpstashRateLimit(ip, opts) {
  const rawUrl = typeof opts?.url === 'string' ? opts.url.trim() : '';
  const token = typeof opts?.token === 'string' ? opts.token.trim() : '';
  if (!rawUrl || !token) return null;
  let base;
  try {
    base = new URL(rawUrl);
  } catch {
    return null;
  }
  // The token must never travel over plaintext http (localhost is
  // allowed for a local Upstash-compatible dev server only).
  const isLocalhost = base.hostname === 'localhost' || base.hostname === '127.0.0.1';
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && isLocalhost)) return null;
  const max = opts.max ?? RATE_LIMIT_MAX_REQUESTS;
  const windowSeconds = Math.max(1, Math.ceil((opts.windowMs ?? RATE_LIMIT_WINDOW_MS) / 1000));
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  const namespace = opts.namespace === 'token' ? 'token-rate-limit' : 'ai-rate-limit';
  const key = `elite-force:${namespace}:${createHash('sha256').update(ip).digest('hex')}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? UPSTASH_TIMEOUT_MS);
  try {
    const res = await fetchImpl(base.href.replace(/\/+$/, ''), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      signal: controller.signal,
      body: JSON.stringify(['EVAL', UPSTASH_RATE_LIMIT_SCRIPT, '1', key, String(windowSeconds)])
    });
    if (!res.ok) return null;
    const data = await res.json();
    const result = data?.result;
    if (!Array.isArray(result) || result.length !== 2) return null;
    const [count, ttl] = result;
    if (typeof count !== 'number' || !Number.isFinite(count)) return null;
    const retryAfterSeconds =
      typeof ttl === 'number' && Number.isFinite(ttl) && ttl > 0 ? Math.ceil(ttl) : windowSeconds;
    if (count > max) return { allowed: false, retryAfterSeconds: Math.max(1, retryAfterSeconds) };
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    // Store unreachable / timed out / unparseable: caller falls back
    // to the in-memory limiter. The error itself is not logged — it
    // could carry the request URL.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * UTF-8 byte length of a raw or parsed body, for the size cap. A
 * parsed object is measured by its JSON form (what the client sent,
 * near enough); an unserialisable body counts as oversized.
 * @param {unknown} body
 * @returns {number}
 */
function bodyByteLength(body) {
  try {
    const text = typeof body === 'string' ? body : JSON.stringify(body ?? '');
    return new TextEncoder().encode(text).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * Apply the per-IP rate limit for one namespace ('ai' or 'token'
 * issuance — separate buckets, same limit/window): distributed via
 * Upstash when configured, in-memory on any store failure or when
 * unconfigured. Never unlimited.
 * @param {string} ip
 * @param {{ rateLimitMax?: number, rateLimitWindowMs?: number, now?: number, rateLimitStore?: Map<string, number[]>, upstashUrl?: string, upstashToken?: string, fetchImpl?: typeof fetch, rateLimitFetchImpl?: typeof fetch, upstashTimeoutMs?: number }} options
 * @param {'ai' | 'token'} namespace
 * @returns {Promise<{ allowed: boolean, retryAfterSeconds: number }>}
 */
async function applyRateLimit(ip, options, namespace) {
  if (options.upstashUrl && options.upstashToken) {
    const distributed = await checkUpstashRateLimit(ip, {
      url: options.upstashUrl,
      token: options.upstashToken,
      max: options.rateLimitMax,
      windowMs: options.rateLimitWindowMs,
      fetchImpl: options.rateLimitFetchImpl ?? options.fetchImpl,
      timeoutMs: options.upstashTimeoutMs,
      namespace
    });
    if (distributed) return distributed;
    // Store failure: fall through to the in-memory limiter.
  }
  return checkRateLimit(namespace === 'token' ? `token:${ip}` : ip, {
    max: options.rateLimitMax,
    windowMs: options.rateLimitWindowMs,
    now: options.now,
    store: options.rateLimitStore
  });
}

/**
 * Transport-agnostic request handler. `body` may be a parsed object
 * or a raw string (parsed here). Returns an HTTP status, the JSON
 * body to send, and any extra response headers — no secrets, no
 * prompt contents, and no raw upstream errors in any of them.
 *
 * `request.headers` is what the adapters pass from the real HTTP
 * request; when present, the browser/content-type guards run. When
 * it is absent (direct core calls in unit tests), those guards are
 * skipped — the deployed entry points always supply headers, so the
 * guard cannot be bypassed from the network, only from inside the
 * process, where the caller already has the key's privileges.
 * `options` injection (fetchImpl, rateLimitStore, now, ...) exists
 * for tests and keeps the original signature backward-compatible.
 * @param {{ method?: string, body?: unknown, headers?: Record<string, unknown>, ip?: string }} request
 * @param {{ apiKey?: string, model?: string, fetchImpl?: typeof fetch, timeoutMs?: number, backoffMs?: number, sleepImpl?: (ms: number) => Promise<void>, now?: number, rateLimitMax?: number, rateLimitWindowMs?: number, rateLimitStore?: Map<string, number[]>, jwtSecret?: string, tokenSecret?: string, upstashUrl?: string, upstashToken?: string, rateLimitFetchImpl?: typeof fetch, upstashTimeoutMs?: number }} [options]
 * @returns {Promise<{ status: number, json: Record<string, unknown>, headers: Record<string, string> }>}
 */
export async function handleAiRequest(request, options = {}) {
  if (request.method !== 'POST') {
    return {
      status: 405,
      json: { ok: false, error: 'Method not allowed. Use POST.', code: 'METHOD_NOT_ALLOWED' },
      headers: { Allow: 'POST' }
    };
  }
  const headers =
    request.headers && typeof request.headers === 'object' ? request.headers : undefined;
  if (headers) {
    if (!isSameHostBrowserRequest(headers)) {
      return {
        status: 403,
        json: {
          ok: false,
          error: 'This endpoint only answers requests from the Elite Force app itself.',
          code: 'FORBIDDEN_ORIGIN'
        },
        headers: {}
      };
    }
    const contentType = headerValue(headers, 'content-type').toLowerCase();
    if (!/^application\/json\s*(;|$)/.test(contentType)) {
      return {
        status: 415,
        json: {
          ok: false,
          error: 'Content-Type must be application/json.',
          code: 'UNSUPPORTED_MEDIA_TYPE'
        },
        headers: {}
      };
    }
  }
  // Optional authentication: inert unless SUPABASE_JWT_SECRET and/or
  // AI_TOKEN_SECRET is configured (the adapters pass them as
  // options.jwtSecret / options.tokenSecret). When set, a valid
  // credential is required before the body is parsed or anything
  // upstream is spent. The 401 is deliberately generic — it never
  // says which check failed, and credentials are never logged. When
  // both are unset, demo behaviour is exactly as before.
  const jwtSecret = typeof options.jwtSecret === 'string' ? options.jwtSecret.trim() : '';
  const tokenSecret = resolveTokenSecret(options.tokenSecret);
  if (jwtSecret || tokenSecret) {
    // Precedence when both are configured: EITHER valid credential
    // passes — the browser sends the server-issued app token
    // (X-EliteForce-Token, works in demo mode); a connected-mode
    // client may send its Supabase JWT (Authorization: Bearer).
    const nowSeconds = options.now !== undefined ? Math.floor(options.now / 1000) : undefined;
    const jwtOk =
      jwtSecret !== '' &&
      verifySupabaseJwt(
        headers ? bearerTokenFrom(headerValue(headers, 'authorization')) : '',
        jwtSecret,
        { nowSeconds }
      );
    const appTokenOk =
      tokenSecret !== '' &&
      verifyAiToken(headers ? headerValue(headers, AI_TOKEN_HEADER) : '', tokenSecret, {
        nowSeconds
      });
    if (!jwtOk && !appTokenOk) {
      return {
        status: 401,
        json: { ok: false, error: 'Authentication required.', code: 'UNAUTHORIZED' },
        headers: { 'WWW-Authenticate': 'Bearer' }
      };
    }
  }
  if (bodyByteLength(request.body) > MAX_BODY_BYTES) {
    return {
      status: 413,
      json: {
        ok: false,
        error: `Request body must be at most ${MAX_BODY_BYTES} bytes.`,
        code: 'PAYLOAD_TOO_LARGE'
      },
      headers: {}
    };
  }
  const apiKey = options.apiKey ?? '';
  if (typeof apiKey !== 'string' || apiKey.length < 20) {
    return {
      status: 503,
      json: {
        ok: false,
        error: 'AI_NOT_CONFIGURED',
        code: 'AI_NOT_CONFIGURED',
        message: 'AI is not configured on the server. Set NVIDIA_API_KEY in the server environment.'
      },
      headers: {}
    };
  }
  let body = request.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body || '{}');
    } catch {
      return {
        status: 400,
        json: { ok: false, error: 'Request body must be valid JSON.', code: 'INVALID_INPUT' },
        headers: {}
      };
    }
  }
  const validated = validateAiRequest(body);
  if (!validated.ok) {
    return {
      status: 400,
      json: { ok: false, error: validated.error, code: validated.code },
      headers: {}
    };
  }
  // Rate limit last, so only requests that would actually spend an
  // upstream call count against the caller.
  const ip = clientIpFrom(headers, request.ip);
  const limit = await applyRateLimit(ip, options, 'ai');
  if (!limit.allowed) {
    return {
      status: 429,
      json: {
        ok: false,
        error: 'Too many AI requests from this connection. Try again in a few minutes.',
        code: 'RATE_LIMITED',
        retryAfterSeconds: limit.retryAfterSeconds
      },
      headers: { 'Retry-After': String(limit.retryAfterSeconds) }
    };
  }
  const upstream = await callNvidiaUpstream(validated.input, {
    apiKey,
    model: options.model,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    backoffMs: options.backoffMs,
    sleepImpl: options.sleepImpl
  });
  if (upstream.ok) {
    const json = { ok: true, text: upstream.text, model: upstream.model };
    if (upstream.usage) json.usage = upstream.usage;
    return { status: 200, json, headers: {} };
  }
  return {
    status: upstream.status ?? 502,
    json: { ok: false, error: upstream.error, code: upstream.code },
    headers: {}
  };
}

/**
 * Transport-agnostic app-token issuance handler (POST /api/token).
 * Same guards as the AI endpoint: same-host Origin/Referer +
 * Sec-Fetch-Site, JSON content-type, body-size cap, and a per-IP
 * rate limit on issuance (separate bucket, same 60 / 10 min,
 * distributed via Upstash when configured). When AI_TOKEN_SECRET is
 * unset/too short it answers 503 TOKEN_NOT_CONFIGURED and the AI
 * endpoint requires no token — local-dev/demo behaviour preserved.
 * The issued token proves only that the request came through our
 * app recently; it is NOT user authentication (see file header).
 * @param {{ method?: string, body?: unknown, headers?: Record<string, unknown>, ip?: string }} request
 * @param {{ tokenSecret?: string, now?: number, rateLimitMax?: number, rateLimitWindowMs?: number, rateLimitStore?: Map<string, number[]>, upstashUrl?: string, upstashToken?: string, fetchImpl?: typeof fetch, rateLimitFetchImpl?: typeof fetch, upstashTimeoutMs?: number }} [options]
 * @returns {Promise<{ status: number, json: Record<string, unknown>, headers: Record<string, string> }>}
 */
export async function handleTokenRequest(request, options = {}) {
  if (request.method !== 'POST') {
    return {
      status: 405,
      json: { ok: false, error: 'Method not allowed. Use POST.', code: 'METHOD_NOT_ALLOWED' },
      headers: { Allow: 'POST' }
    };
  }
  const headers =
    request.headers && typeof request.headers === 'object' ? request.headers : undefined;
  if (headers) {
    if (!isSameHostBrowserRequest(headers)) {
      return {
        status: 403,
        json: {
          ok: false,
          error: 'This endpoint only answers requests from the Elite Force app itself.',
          code: 'FORBIDDEN_ORIGIN'
        },
        headers: {}
      };
    }
    const contentType = headerValue(headers, 'content-type').toLowerCase();
    if (!/^application\/json\s*(;|$)/.test(contentType)) {
      return {
        status: 415,
        json: {
          ok: false,
          error: 'Content-Type must be application/json.',
          code: 'UNSUPPORTED_MEDIA_TYPE'
        },
        headers: {}
      };
    }
  }
  if (bodyByteLength(request.body) > MAX_BODY_BYTES) {
    return {
      status: 413,
      json: {
        ok: false,
        error: `Request body must be at most ${MAX_BODY_BYTES} bytes.`,
        code: 'PAYLOAD_TOO_LARGE'
      },
      headers: {}
    };
  }
  const secret = resolveTokenSecret(options.tokenSecret);
  if (!secret) {
    return {
      status: 503,
      json: {
        ok: false,
        error: 'App tokens are not configured on the server.',
        code: 'TOKEN_NOT_CONFIGURED'
      },
      headers: {}
    };
  }
  const ip = clientIpFrom(headers, request.ip);
  const limit = await applyRateLimit(ip, options, 'token');
  if (!limit.allowed) {
    return {
      status: 429,
      json: {
        ok: false,
        error: 'Too many token requests from this connection. Try again in a few minutes.',
        code: 'RATE_LIMITED',
        retryAfterSeconds: limit.retryAfterSeconds
      },
      headers: { 'Retry-After': String(limit.retryAfterSeconds) }
    };
  }
  const issued = issueAiToken(secret, {
    nowSeconds: options.now !== undefined ? Math.floor(options.now / 1000) : undefined
  });
  // issueAiToken only returns null for an unusable secret, already
  // excluded above; guard anyway rather than dereference blindly.
  if (!issued) {
    return {
      status: 503,
      json: {
        ok: false,
        error: 'App tokens are not configured on the server.',
        code: 'TOKEN_NOT_CONFIGURED'
      },
      headers: {}
    };
  }
  return {
    status: 200,
    json: {
      ok: true,
      token: issued.token,
      expiresAt: issued.expiresAt,
      expiresInSeconds: issued.expiresInSeconds
    },
    headers: {}
  };
}

/**
 * Vercel serverless adapter. Vercel parses a JSON body into
 * `req.body` for us; a raw string body is handled by handleAiRequest.
 * Real request headers are always forwarded, so the origin /
 * content-type guards and per-IP rate limit always run in deployment
 * (they are skipped only for header-less direct core calls in tests).
 * @param {{ method?: string, body?: unknown, headers?: Record<string, unknown>, socket?: { remoteAddress?: string } }} req
 * @param {{ status: (code: number) => { json: (body: unknown) => void }, json: (body: unknown) => void, setHeader?: (name: string, value: string) => void }} res
 * @returns {Promise<void>}
 */
export default async function handler(req, res) {
  const result = await handleAiRequest(
    {
      method: req.method,
      body: req.body,
      headers: req.headers,
      ip: req.socket?.remoteAddress
    },
    {
      apiKey: process.env.NVIDIA_API_KEY,
      model: process.env.NVIDIA_MODEL,
      // Optional hardening (inert when unset — see file header):
      // Supabase JWT auth + distributed Upstash rate limiting.
      jwtSecret: process.env.SUPABASE_JWT_SECRET,
      tokenSecret: process.env.AI_TOKEN_SECRET,
      upstashUrl: process.env.UPSTASH_REDIS_REST_URL,
      upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN
    }
  );
  if (typeof res.setHeader === 'function') {
    // AI answers are per-request and may reflect user input: never
    // let a shared cache store or replay them.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    for (const [name, value] of Object.entries(result.headers)) {
      res.setHeader(name, value);
    }
  }
  res.status(result.status).json(result.json);
}

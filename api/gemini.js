/**
 * @file api/gemini.js
 * Vercel serverless proxy for Google Gemini — Elite Force AI backend.
 *
 * SECURITY: the Gemini API key lives server-side ONLY, in the
 * `GEMINI_API_KEY` environment variable (set in the Vercel dashboard,
 * never in the repo, never with a VITE_ prefix). It is never sent to
 * the browser, never logged, and never echoed back in a response.
 * The browser calls only this same-origin endpoint — see
 * src/services/aiClient.js, which never talks to Google directly.
 *
 * The transport-agnostic core is `handleAiRequest()` (pure inputs in,
 * `{ status, json }` out). The default export below is the thin Vercel
 * adapter for it, and netlify/functions/gemini.js is the thin Netlify
 * adapter for the same core — so both hosts share one validation and
 * upstream implementation instead of two copies.
 *
 * Shape note (follows the sibling AURA project's api/gemini.js):
 * server env only, input validated server-side, structured JSON out,
 * no raw upstream errors returned verbatim.
 */

/** AI tasks the frontend may ask for. Must stay in sync with aiPrompts.js. */
export const AI_TASKS = ['mistake-analysis', 'question-solve', 'tutor', 'study-plan'];

/** Longest prompt the server accepts (characters, after sanitising). */
export const MAX_INPUT_CHARS = 4000;

/** Fallback model when GEMINI_MODEL is unset. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';

/** Upstream call budget (ms). Matches the frontend client's timeout. */
export const UPSTREAM_TIMEOUT_MS = 30000;

/** Backoff between the single retry on a retryable upstream failure (ms). */
export const RETRY_BACKOFF_MS = 500;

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
 * Resolve the model name from env, rejecting anything that is not a
 * plain model id (so it can never smuggle a path/query into the URL).
 * @param {unknown} value
 * @returns {string}
 */
function resolveModel(value) {
  if (typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(value)) {
    return value;
  }
  return DEFAULT_GEMINI_MODEL;
}

/**
 * One attempt against the Gemini REST endpoint. Returns a tagged
 * result so the caller can decide whether a retry is allowed.
 * @param {string} prompt
 * @param {{ apiKey: string, model: string, fetchImpl: typeof fetch, timeoutMs: number }} opts
 * @returns {Promise<{ retryable: boolean, result: { ok: boolean, text?: string, model?: string, usage?: object, error?: string, code?: string, status?: number } }>}
 */
async function attemptGeminiCall(prompt, opts) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${opts.model}:generateContent`;
    const res = await opts.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': opts.apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1200 }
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
        return {
          retryable: true,
          result: { ok: false, error: 'Upstream rate limit reached.', code: 'RATE_LIMITED', status: 429 }
        };
      }
      if (res.status >= 500) {
        return {
          retryable: true,
          result: { ok: false, error: 'Upstream service failed.', code: 'UPSTREAM_ERROR', status: 502 }
        };
      }
      // 4xx (other than 429) is our request's fault: never retry, and
      // never forward the upstream body verbatim.
      return {
        retryable: false,
        result: { ok: false, error: 'Upstream request was rejected.', code: 'UPSTREAM_ERROR', status: 502 }
      };
    }
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== 'string' || !text.trim()) {
      return {
        retryable: false,
        result: { ok: false, error: 'Upstream returned an empty response.', code: 'UPSTREAM_ERROR', status: 502 }
      };
    }
    const usageMeta = data?.usageMetadata;
    const result = { ok: true, text: text.trim().slice(0, 8000), model: opts.model };
    if (usageMeta && typeof usageMeta === 'object') {
      const usage = {};
      for (const key of ['promptTokenCount', 'candidatesTokenCount', 'totalTokenCount']) {
        const value = usageMeta[key];
        if (typeof value === 'number') usage[key] = value;
      }
      if (Object.keys(usage).length > 0) result.usage = usage;
    }
    return { retryable: false, result };
  } catch (err) {
    if (err && typeof err === 'object' && /** @type {{ name?: unknown }} */ (err).name === 'AbortError') {
      return {
        retryable: false,
        result: { ok: false, error: 'Upstream request timed out.', code: 'TIMEOUT', status: 504 }
      };
    }
    // Network failure: retryable once.
    return {
      retryable: true,
      result: { ok: false, error: 'Could not reach the upstream service.', code: 'UPSTREAM_ERROR', status: 502 }
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Call Gemini with one retry on 429 / 5xx / network failure only.
 * Never retries on other 4xx, and never retries a timeout.
 * @param {string} prompt
 * @param {{ apiKey: string, model: string, fetchImpl?: typeof fetch, timeoutMs?: number, backoffMs?: number, sleepImpl?: (ms: number) => Promise<void> }} [opts]
 * @returns {Promise<{ ok: boolean, text?: string, model?: string, usage?: object, error?: string, code?: string, status?: number }>}
 */
export async function callGeminiUpstream(prompt, opts) {
  const apiKey = opts?.apiKey ?? '';
  const model = resolveModel(opts?.model);
  const fetchImpl = opts?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = opts?.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const backoffMs = opts?.backoffMs ?? RETRY_BACKOFF_MS;
  const sleepImpl = opts?.sleepImpl ?? sleep;
  /** @type {ReturnType<typeof attemptGeminiCall> extends Promise<infer T> ? T : never} */
  let last = {
    retryable: false,
    result: { ok: false, error: 'Upstream request failed.', code: 'UPSTREAM_ERROR', status: 502 }
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    last = await attemptGeminiCall(prompt, { apiKey, model, fetchImpl, timeoutMs });
    if (!last.retryable || attempt === 1) return last.result;
    await sleepImpl(backoffMs);
  }
  return last.result;
}

/**
 * Transport-agnostic request handler. `body` may be a parsed object or
 * a raw JSON string; `options.apiKey` is the server env value.
 * Returns an HTTP status plus the JSON body to send — no secrets, no
 * prompt contents, and no raw upstream errors in either.
 * @param {{ method?: string, body?: unknown }} request
 * @param {{ apiKey?: string, model?: string, fetchImpl?: typeof fetch, timeoutMs?: number, backoffMs?: number, sleepImpl?: (ms: number) => Promise<void> }} [options]
 * @returns {Promise<{ status: number, json: Record<string, unknown> }>}
 */
export async function handleAiRequest(request, options = {}) {
  if (request.method !== 'POST') {
    return {
      status: 405,
      json: { ok: false, error: 'Method not allowed. Use POST.', code: 'METHOD_NOT_ALLOWED' }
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
        message: 'AI is not configured on the server. Set GEMINI_API_KEY in the server environment.'
      }
    };
  }
  let body = request.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body || '{}');
    } catch {
      return {
        status: 400,
        json: { ok: false, error: 'Request body must be valid JSON.', code: 'INVALID_INPUT' }
      };
    }
  }
  const validated = validateAiRequest(body);
  if (!validated.ok) {
    return { status: 400, json: { ok: false, error: validated.error, code: validated.code } };
  }
  const upstream = await callGeminiUpstream(validated.input, {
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
    return { status: 200, json };
  }
  return {
    status: upstream.status ?? 502,
    json: { ok: false, error: upstream.error, code: upstream.code }
  };
}

/**
 * Vercel serverless adapter. Vercel parses a JSON body into
 * `req.body` for us; a raw string body is handled by handleAiRequest.
 * @param {{ method?: string, body?: unknown }} req
 * @param {{ status: (code: number) => { json: (body: unknown) => void }, json: (body: unknown) => void }} res
 * @returns {Promise<void>}
 */
export default async function handler(req, res) {
  const result = await handleAiRequest(
    { method: req.method, body: req.body },
    { apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL }
  );
  res.status(result.status).json(result.json);
}

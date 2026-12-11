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
 */

/** AI tasks the frontend may ask for. Must stay in sync with aiPrompts.js. */
export const AI_TASKS = ['mistake-analysis', 'question-solve', 'tutor', 'study-plan'];

/** Longest prompt the server accepts (characters, after sanitising). */
export const MAX_INPUT_CHARS = 4000;

/** NVIDIA NIM chat completions endpoint (OpenAI-compatible). */
export const NVIDIA_API_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';

/** Fallback model when NVIDIA_MODEL is unset. */
export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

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
        // 4096, not 1200: this Nemotron model reasons before it
        // answers, spending ~2,100 tokens on chain-of-thought for a
        // typical question. At max_tokens 1200 the budget ran out
        // mid-reasoning (finish_reason "length", content null) and
        // the endpoint returned an empty response for every real
        // question, while trivial questions still answered. The
        // reasoning tokens are not shown to the user — only the
        // final content is returned.
        max_tokens: 4096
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
        const upstreamMessage =
          typeof data?.error?.message === 'string' ? data.error.message : '';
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
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) {
      return {
        retryable: false,
        result: { ok: false, error: 'Upstream returned an empty response.', code: 'UPSTREAM_ERROR', status: 502 }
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
 * Transport-agnostic request handler. `body` may be a parsed object
 * or a raw string (parsed here). Returns an HTTP status plus the JSON
 * body to send — no secrets, no prompt contents, and no raw upstream
 * errors in either.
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
        message: 'AI is not configured on the server. Set NVIDIA_API_KEY in the server environment.'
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
    { apiKey: process.env.NVIDIA_API_KEY, model: process.env.NVIDIA_MODEL }
  );
  res.status(result.status).json(result.json);
}

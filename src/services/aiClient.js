/**
 * @file src/services/aiClient.js
 * Frontend client for the Elite Force AI backend.
 *
 * Calls ONLY the same-origin `/api/nvidia` endpoint (the Vercel
 * serverless function in api/nvidia.js). It never talks to NVIDIA
 * directly and never references any API key — there is no key in this
 * file, in any form. When the server is not configured, the server
 * answers 503 with code `AI_NOT_CONFIGURED`; this client surfaces
 * that distinctly (see `isAiErrorNotConfigured`) so the UI can show
 * "AI is not set up yet" instead of ever inventing a fake answer.
 */

import { AI_TASKS } from './aiPrompts.js';

/** Same-origin AI endpoint — no other host is ever called. */
export const AI_API_PATH = '/api/nvidia';

/** Request budget (ms); matches the server-side upstream timeout. */
export const AI_CLIENT_TIMEOUT_MS = 30000;

/** Backoff between the single retry (ms). */
export const AI_CLIENT_RETRY_BACKOFF_MS = 500;

/** Longest input the client will send (characters). */
export const AI_MAX_INPUT_CHARS = 4000;

/**
 * Typed error for AI backend failures. `callAi` converts these
 * into `{ ok: false, error, code }` results; the class is exported so
 * callers that prefer throwing can use the same codes.
 */
export class AIError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'AIError';
    /** @type {string} */
    this.code = code;
  }
}

/**
 * @typedef {{ ok: true, text: string, model?: string, usage?: { prompt_tokens?: number, completion_tokens?: number, total_tokens?: number } }} AiSuccess
 * @typedef {{ ok: false, error: string, code: string }} AiFailure
 * @typedef {AiSuccess | AiFailure} AiResult
 * @typedef {{ result: AiResult, retry: boolean }} AttemptOutcome
 */

/** @param {number} ms @returns {Promise<void>} */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Read the machine code from a server error body, if it has one.
 * @param {unknown} data
 * @returns {string}
 */
function errorCodeOf(data) {
  if (data && typeof data === 'object') {
    const record = /** @type {Record<string, unknown>} */ (data);
    if (typeof record.code === 'string' && record.code) return record.code;
    if (typeof record.error === 'string' && record.error) return record.error;
  }
  return '';
}

/**
 * Read a human message from a server error body, if it has one.
 * @param {unknown} data
 * @returns {string}
 */
function errorMessageOf(data) {
  if (data && typeof data === 'object') {
    const record = /** @type {Record<string, unknown>} */ (data);
    if (typeof record.message === 'string' && record.message) return record.message;
    if (typeof record.error === 'string' && record.error) return record.error;
  }
  return '';
}

/**
 * One attempt against /api/nvidia. Returns whether the caller may
 * retry (network failure, 429, or 5xx — except a 503 that means the
 * server is not configured, which retrying cannot fix).
 * @param {typeof fetch} doFetch
 * @param {string} task
 * @param {string} input
 * @param {number} timeoutMs
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<AttemptOutcome>}
 */
async function attemptAiCall(doFetch, task, input, timeoutMs, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  try {
    const res = await doFetch(AI_API_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({ task, input })
    });
    /** @type {any} */
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (res.ok) {
      const text = data?.text;
      if (typeof text !== 'string' || !text.trim()) {
        return {
          retry: false,
          result: {
            ok: false,
            error: 'The AI service returned an empty response.',
            code: 'UPSTREAM_ERROR'
          }
        };
      }
      /** @type {AiSuccess} */
      const success = { ok: true, text };
      if (typeof data?.model === 'string' && data.model) success.model = data.model;
      if (data?.usage && typeof data.usage === 'object') success.usage = data.usage;
      return { retry: false, result: success };
    }
    const code = errorCodeOf(data);
    if (res.status === 503 && code === 'AI_NOT_CONFIGURED') {
      return {
        retry: false,
        result: {
          ok: false,
          error: 'AI is not set up yet. Ask a teacher to configure it — no AI answer is available.',
          code: 'AI_NOT_CONFIGURED'
        }
      };
    }
    if (res.status === 429) {
      // Never retried: the server already tried once, and retrying a
      // rate limit immediately only burns more of the free quota.
      return {
        retry: false,
        result: {
          ok: false,
          error:
            code === 'QUOTA_EXCEEDED'
              ? 'The AI free limit is used up for now. It resets later — enabling billing for the key in Google AI Studio makes it answer always.'
              : 'The AI service is busy. Try again in a moment.',
          code: code || 'RATE_LIMITED'
        }
      };
    }
    if (res.status >= 500) {
      return {
        retry: true,
        result: {
          ok: false,
          error: 'The AI service failed. Try again in a moment.',
          code: 'UPSTREAM_ERROR'
        }
      };
    }
    return {
      retry: false,
      result: {
        ok: false,
        error: errorMessageOf(data) || 'The AI request was rejected.',
        code: code || 'INVALID_INPUT'
      }
    };
  } catch (err) {
    if (
      err &&
      typeof err === 'object' &&
      /** @type {{ name?: unknown }} */ (err).name === 'AbortError'
    ) {
      return {
        retry: false,
        result: { ok: false, error: 'The AI request timed out.', code: 'TIMEOUT' }
      };
    }
    return {
      retry: true,
      result: { ok: false, error: 'Could not reach the AI service.', code: 'UPSTREAM_ERROR' }
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Call the AI backend. Validates locally first (no fetch on bad
 * input), times out after `timeoutMs`, and retries ONCE on a network
 * failure or a 5xx — never on a 429 (retrying a rate limit only burns
 * more of the free quota) and never when the server reports
 * AI_NOT_CONFIGURED.
 * @param {{ task: string, input?: unknown, prompt?: unknown, timeoutMs?: number, backoffMs?: number, fetchImpl?: typeof fetch, signal?: AbortSignal }} args
 * @returns {Promise<AiResult>}
 */
export async function callAi({
  task,
  input,
  prompt,
  timeoutMs = AI_CLIENT_TIMEOUT_MS,
  backoffMs = AI_CLIENT_RETRY_BACKOFF_MS,
  fetchImpl,
  signal
}) {
  const text = typeof input === 'string' ? input : typeof prompt === 'string' ? prompt : '';
  const trimmed = text.trim();
  if (
    typeof task !== 'string' ||
    !AI_TASKS.includes(/** @type {import('./aiPrompts.js').AiTask} */ (task))
  ) {
    return { ok: false, error: `Unknown AI task: ${String(task)}.`, code: 'INVALID_INPUT' };
  }
  if (!trimmed) {
    return { ok: false, error: 'Input is required.', code: 'INVALID_INPUT' };
  }
  if (trimmed.length > AI_MAX_INPUT_CHARS) {
    return {
      ok: false,
      error: `Input must be at most ${AI_MAX_INPUT_CHARS} characters.`,
      code: 'INVALID_INPUT'
    };
  }
  const doFetch = fetchImpl ?? globalThis.fetch;
  /** @type {AiResult} */
  let lastFailure = { ok: false, error: 'The AI service failed.', code: 'UPSTREAM_ERROR' };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const outcome = await attemptAiCall(doFetch, task, trimmed, timeoutMs, signal);
    if (!outcome.retry || attempt === 1) return outcome.result;
    lastFailure = outcome.result;
    await sleep(backoffMs);
  }
  return lastFailure;
}

/**
 * True when a result means the server has no AI configured, so the UI
 * should show "AI is not set up yet" and never a fabricated answer.
 * @param {AiResult | null | undefined} result
 * @returns {boolean}
 */
export function isAiErrorNotConfigured(result) {
  if (!result || result.ok) return false;
  return result.code === 'AI_NOT_CONFIGURED' || result.error === 'AI_NOT_CONFIGURED';
}

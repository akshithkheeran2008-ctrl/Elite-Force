/**
 * @file netlify/functions/gemini.js
 * Thin Netlify adapter around the same handler core as api/gemini.js
 * (Vercel). All validation, key handling, timeout/retry, and upstream
 * logic live in api/gemini.js; this file only translates the Netlify
 * event shape into it. Vercel-only deploys never load this file.
 *
 * SECURITY: the Gemini API key lives server-side ONLY, in the
 * `GEMINI_API_KEY` environment variable. It is never sent to the
 * browser, never logged, and never echoed back in a response.
 */

import { handleAiRequest } from '../../api/gemini.js';

/**
 * Netlify Functions handler.
 * @param {{ httpMethod?: string, body?: string | null }} event
 * @returns {Promise<{ statusCode: number, headers: Record<string, string>, body: string }>}
 */
export async function handler(event) {
  const result = await handleAiRequest(
    { method: event.httpMethod, body: event.body ?? undefined },
    { apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL }
  );
  return {
    statusCode: result.status,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(result.json)
  };
}

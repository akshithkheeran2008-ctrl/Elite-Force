/*
 * A hidden blessing over this security boundary — server-side only, never rendered.
 *
 * ॐ भूर्भुवः स्वः
 * तत्सवितुर्वरेण्यं
 * भर्गो देवस्य धीमहि
 * धियो यो नः प्रचोदयात्॥
 */

/**
 * @file netlify/functions/nvidia.js
 * Thin Netlify adapter around the same handler core as api/nvidia.js
 * (Vercel). All validation, key handling, timeout/retry, upstream
 * logic AND the abuse guards (same-host Origin/Referer check,
 * content-type, body-size cap, per-IP rate limit) live in
 * api/nvidia.js; this file only translates the Netlify event shape
 * into it. Vercel-only deploys never load this file.
 *
 * SECURITY: the NVIDIA API key lives server-side ONLY, in the
 * `NVIDIA_API_KEY` environment variable. It is never sent to the
 * browser, never logged, and never echoed back in a response.
 * Real event headers are always forwarded, so the core's guards
 * always run in deployment. netlify.toml rewrites /api/nvidia to
 * this function so the browser's same-origin call works unchanged.
 * The optional hardening env vars (SUPABASE_JWT_SECRET, AI_TOKEN_SECRET,
 * UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN — inert when
 * unset, see api/nvidia.js) are forwarded exactly as on Vercel, so
 * both hosts enforce identical auth and rate limiting.
 */

import { handleAiRequest } from '../../api/nvidia.js';

/**
 * Netlify Functions handler.
 * @param {{ httpMethod?: string, body?: string | null, headers?: Record<string, string> }} event
 * @returns {Promise<{ statusCode: number, headers: Record<string, string>, body: string }>}
 */
export async function handler(event) {
  const result = await handleAiRequest(
    {
      method: event.httpMethod,
      body: event.body ?? undefined,
      headers: event.headers ?? {}
    },
    {
      apiKey: process.env.NVIDIA_API_KEY,
      model: process.env.NVIDIA_MODEL,
      jwtSecret: process.env.SUPABASE_JWT_SECRET,
      tokenSecret: process.env.AI_TOKEN_SECRET,
      upstashUrl: process.env.UPSTASH_REDIS_REST_URL,
      upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN
    }
  );
  return {
    statusCode: result.status,
    headers: {
      'Content-Type': 'application/json',
      // AI answers are per-request and may reflect user input: never
      // let a shared cache store or replay them.
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...result.headers
    },
    body: JSON.stringify(result.json)
  };
}

/**
 * @file netlify/functions/token.js
 * Thin Netlify adapter around the same app-token issuance core as
 * api/token.js (Vercel): `handleTokenRequest` in api/nvidia.js.
 * All guards, issuance rate limiting and HMAC signing live there;
 * this file only translates the Netlify event shape into it.
 * AI_TOKEN_SECRET (and the optional Upstash pair) are forwarded
 * exactly as on Vercel, inert when unset. Note: netlify.toml needs
 * a /api/token rewrite to this function for the browser's
 * same-origin call to reach it, mirroring the /api/nvidia rewrite.
 */

import { handleTokenRequest } from '../../api/nvidia.js';

/**
 * Netlify Functions handler.
 * @param {{ httpMethod?: string, body?: string | null, headers?: Record<string, string> }} event
 * @returns {Promise<{ statusCode: number, headers: Record<string, string>, body: string }>}
 */
export async function handler(event) {
  const result = await handleTokenRequest(
    {
      method: event.httpMethod,
      body: event.body ?? undefined,
      headers: event.headers ?? {}
    },
    {
      tokenSecret: process.env.AI_TOKEN_SECRET,
      upstashUrl: process.env.UPSTASH_REDIS_REST_URL,
      upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN
    }
  );
  return {
    statusCode: result.status,
    headers: {
      'Content-Type': 'application/json',
      // A token response must never be stored by a shared cache.
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...result.headers
    },
    body: JSON.stringify(result.json)
  };
}

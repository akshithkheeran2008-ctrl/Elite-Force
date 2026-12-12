/**
 * @file api/token.js
 * Vercel serverless endpoint issuing short-lived app tokens
 * (POST /api/token). All logic — origin guards, issuance rate
 * limiting, HMAC signing with the server-side AI_TOKEN_SECRET —
 * lives in api/nvidia.js (`handleTokenRequest`); this file is only
 * the thin Vercel adapter, mirroring api/nvidia.js's own adapter.
 * netlify/functions/token.js is the Netlify twin.
 *
 * When AI_TOKEN_SECRET is unset the core answers
 * 503 TOKEN_NOT_CONFIGURED and /api/nvidia requires no token
 * (local-dev/demo behaviour). The token proves the request came
 * through our app recently; it is NOT user authentication.
 */

import { handleTokenRequest } from './nvidia.js';

/**
 * Vercel serverless adapter. Real request headers are always
 * forwarded, so the origin/content-type guards and per-IP issuance
 * rate limit always run in deployment.
 * @param {{ method?: string, body?: unknown, headers?: Record<string, unknown>, socket?: { remoteAddress?: string } }} req
 * @param {{ status: (code: number) => { json: (body: unknown) => void }, json: (body: unknown) => void, setHeader?: (name: string, value: string) => void }} res
 * @returns {Promise<void>}
 */
export default async function handler(req, res) {
  const result = await handleTokenRequest(
    {
      method: req.method,
      body: req.body,
      headers: req.headers,
      ip: req.socket?.remoteAddress
    },
    {
      tokenSecret: process.env.AI_TOKEN_SECRET,
      upstashUrl: process.env.UPSTASH_REDIS_REST_URL,
      upstashToken: process.env.UPSTASH_REDIS_REST_TOKEN
    }
  );
  if (typeof res.setHeader === 'function') {
    // A token response must never be stored by a shared cache.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    for (const [name, value] of Object.entries(result.headers)) {
      res.setHeader(name, value);
    }
  }
  res.status(result.status).json(result.json);
}

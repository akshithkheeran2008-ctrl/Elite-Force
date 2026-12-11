/// <reference types="vite/client" />
/**
 * @file Supabase client for Elite Force (Phase 1).
 *
 * Config comes ONLY from the env vars VITE_SUPABASE_URL and
 * VITE_SUPABASE_ANON_KEY — never hardcoded, never committed (see
 * .env.example for the placeholder shape). The service-role key must
 * NEVER appear in frontend code: it bypasses row-level security, so it
 * belongs only in a server-side function, and Phase 1 does not need it.
 *
 * The SDK is lazy-loaded with a dynamic import, so demo mode (no config)
 * never downloads it: the entry bundle stays free of Supabase code.
 * `getSupabaseClient()` returns null when the app is not configured.
 */

/** Supabase project URLs look like https://<ref>.supabase.co */
const SUPABASE_URL_PATTERN = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i;

/**
 * Pure config check, testable without `import.meta.env`: both env vars
 * must be present and the URL must look like a Supabase project URL.
 * @param {{ VITE_SUPABASE_URL?: unknown, VITE_SUPABASE_ANON_KEY?: unknown }} env
 * @returns {boolean}
 */
export function isSupabaseConfigured(env) {
  const url = typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : '';
  const key =
    typeof env.VITE_SUPABASE_ANON_KEY === 'string' ? env.VITE_SUPABASE_ANON_KEY.trim() : '';
  return url.length > 0 && SUPABASE_URL_PATTERN.test(url) && key.length > 0;
}

/** Read the two Supabase env vars. The cast goes through `unknown`
 * because the Vite client types for `import.meta.env` are not visible
 * to this repo's typechecks (jsconfig + tsconfig.domain). */
function readEnv() {
  const env = /** @type {unknown} */ (import.meta.env);
  const vars = /** @type {{ VITE_SUPABASE_URL?: unknown, VITE_SUPABASE_ANON_KEY?: unknown }} */ (
    env
  );
  return {
    url: typeof vars.VITE_SUPABASE_URL === 'string' ? vars.VITE_SUPABASE_URL : '',
    key: typeof vars.VITE_SUPABASE_ANON_KEY === 'string' ? vars.VITE_SUPABASE_ANON_KEY : ''
  };
}

/** Read the real Vite env and check it. */
export function isConfigured() {
  const { url, key } = readEnv();
  return isSupabaseConfigured({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key });
}

/** @type {Promise<import('@supabase/supabase-js').SupabaseClient | null> | null} */
let clientPromise = null;

/**
 * Lazily create (and cache) the Supabase client. Returns null when the
 * app is not configured, so demo mode never imports the SDK.
 * @returns {Promise<import('@supabase/supabase-js').SupabaseClient | null>}
 */
export function getSupabaseClient() {
  if (clientPromise) return clientPromise;
  clientPromise = (async () => {
    if (!isConfigured()) return null;
    const { url, key } = readEnv();
    const { createClient } = await import('@supabase/supabase-js');
    return createClient(url, key);
  })();
  return clientPromise;
}

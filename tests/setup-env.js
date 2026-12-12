/**
 * Global test setup: seal server-secret environment variables.
 *
 * The deploy gate runs this suite inside the Vercel build, where
 * production env vars (AI_TOKEN_SECRET, SUPABASE_JWT_SECRET, Upstash
 * credentials, the NVIDIA key) are present in process.env. Tests must
 * behave identically with or without them: each test that needs a
 * secret sets its own explicitly. Without this seal, handler tests
 * that assume "no secret configured = open demo" fail only in the
 * deploy build — exactly the failure this file exists to prevent.
 */
for (const key of [
  'AI_TOKEN_SECRET',
  'SUPABASE_JWT_SECRET',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'NVIDIA_API_KEY'
]) {
  delete process.env[key];
}

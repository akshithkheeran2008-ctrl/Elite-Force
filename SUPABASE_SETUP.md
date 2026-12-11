# Supabase setup for Elite Force (Phase 1)

This is the one-time setup only Akshith can do: create the free Supabase
project, run the migration, and set two env vars. Until this is done the
app runs in **demo mode** on the seeded data — that is by design, not an
error.

> What could NOT be tested yet: there is no live Supabase project, so the
> connected path (sign-up, RLS, persistence across refresh) has been
> code-reviewed and unit-tested only. The exact commands to verify it
> once the project exists are in step 6 below.

## 1. Create the project

1. Go to https://supabase.com/dashboard and sign in (or create a free account).
2. **New project** → name it `elite-force` (any name works), pick a region close to India (e.g. Mumbai / `ap-south-1`), set a database password and save it somewhere safe.
3. Wait for the project to finish provisioning (about a minute).

## 2. Run the migration

1. In the project dashboard, open **SQL Editor** → **New query**.
2. Paste the whole contents of `supabase/migrations/001_init.sql` from this repo.
3. **Run**. It creates five tables (`profiles`, `students`, `tests`,
   `mistakes`, `performance_records`), enables row-level security on all
   of them, adds the policies, and creates the `handle_new_user()`
   trigger that makes a `profiles` row whenever someone signs up.
4. Confirm in **Table Editor** that the five tables exist.

## 3. Check auth settings

1. Open **Authentication** → **Providers** → **Email** and make sure it is enabled.
2. Decide on confirm-email:
   - **Confirm email ON** (default): after sign-up the user gets a confirmation email and must click it before they can sign in. The app shows "check your email to confirm it" in that case.
   - **Confirm email OFF**: sign-up signs the user straight in. Turn it off in **Authentication** → **Providers** → **Email** → "Confirm email" if you want the fastest demo flow.
3. No other provider is needed for Phase 1.

## 4. Copy the two env vars

1. Open **Project Settings** → **API**.
2. Copy the **Project URL** (`https://YOUR-PROJECT.supabase.co`) and the **anon / publishable key**.
3. Locally, copy `.env.example` to `.env` and fill in the two values:

   ```bash
   cp .env.example .env
   ```

   ```env
   VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR-ANON-KEY
   ```

   Never commit `.env` (it is already in `.gitignore`). Never put the **service-role key** anywhere in this app — it bypasses row-level security, and Phase 1 does not need it at all.

## 5. Set the same two vars in Vercel

1. Vercel dashboard → the `eliteforce` project → **Settings** → **Environment Variables**.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the same values, for **Production** (and Preview if you want preview deploys to connect too).
3. **Redeploy** (or push a commit) so the new build picks them up — Vite bakes env vars in at build time, so changing them without a redeploy does nothing.

## 6. Verify the connected path

Run these once the project exists:

```bash
npm run dev
```

1. Open http://localhost:5175 — the sidebar **Account** panel should now say **"Connected to Supabase"** instead of "Demo mode".
2. **Create an account** as a teacher (email + password of 8+ characters). If confirm-email is on, click the link in the email first, then sign in.
3. Check **Table Editor → profiles**: your row is there with role `teacher` (created by the trigger).
4. Log a mistake from the Dashboard form. It should appear in the counts.
5. **Refresh the page.** The mistake must still be there — that is the persistence check. In **Table Editor → mistakes** you should see the row with the engine's classification in the `type` column.
6. Sign out, create a second account as a **student**, sign in, and confirm that student sees only their own rows (in Phase 1 the student has no linked student row yet, so they see the empty state — teacher/student linking is Phase 3).

## 7. If something goes wrong

- **"Demo mode" still shows:** the env vars are missing or wrong. Check `.env` is in the repo root, restart `npm run dev` (Vite only reads `.env` at startup), and check the URL looks like `https://<ref>.supabase.co`.
- **Sign-up fails with a database error:** the migration in step 2 did not run, or the `handle_new_user()` trigger is missing — re-run `supabase/migrations/001_init.sql` in the SQL editor and check for errors in its output.
- **Rows are invisible after sign-in:** a row-level security policy is blocking the read. In the SQL editor, run `select * from public.mistakes;` as the `postgres` role to confirm the row exists, then check the policies in **Authentication** → **Policies**.
- **"Invalid API key":** the anon key in `.env` does not match the project — re-copy it from **Project Settings** → **API**.

## What Phase 1 deliberately does not do

- No Gemini AI (Phase 2), no teacher portal (Phase 3), no student dashboard / goals / streaks / badges (Phase 4), no PDF reports or score predictions (Phase 5).
- The audit hash chain is still computed in the browser; server-side audit anchoring is a later phase (see `docs/upgrade-audit-and-plan.md`).
- The seeded demo data is NOT copied into Supabase automatically. Connected mode starts with empty tables — teachers add their own students and tests (Phase 3 UI) or insert rows in the Table Editor.

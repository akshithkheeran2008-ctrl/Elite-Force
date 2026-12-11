# Supabase setup for Elite Force

This is the one-time setup only Akshith can do: create the free Supabase
project, run the migrations, set the env vars, and promote the first
teacher. Until this is done the app runs in **demo mode** on the seeded
data — that is by design, not an error.

> What could NOT be tested yet: there is no live Supabase project, so the
> connected path (sign-up, RLS, persistence across refresh, AI
> interaction logging) has been code-reviewed and unit-tested only. The
> exact commands to verify it once the project exists are in step 7
> below. The same applies to the NVIDIA key: no live NVIDIA call has
> been made from this checkout.

## 1. Create the project

1. Go to https://supabase.com/dashboard and sign in (or create a free account).
2. **New project** → name it `elite-force` (any name works), pick a region close to India (e.g. Mumbai / `ap-south-1`), set a database password and save it somewhere safe.
3. Wait for the project to finish provisioning (about a minute).

## 2. Run the migrations

In the project dashboard, open **SQL Editor** → **New query** and run
each file from `supabase/migrations/` in this order (each file is
idempotent — safe to re-run):

1. `001_init.sql` — five tables (`profiles`, `students`, `tests`,
   `mistakes`, `performance_records`), row-level security on all of
   them, the policies, and the `handle_new_user()` trigger that makes a
   `profiles` row whenever someone signs up.
2. `002_ai_interactions.sql` — one table, `ai_interactions`, for the AI
   backend (`api/nvidia.js` + `src/services/aiClient.js`). Owner-only
   row-level security, no update policy (logged interactions are
   immutable). Only a truncated summary of the input (first 500
   characters) is stored — full prompts are never stored.
3. `003_custom_taxonomy.sql` — one table, `custom_topics`, for the
   per-user custom subjects/topics behind "+ New subject" / "+ New
   topic" in the mistake form. A custom subject with no topics yet is a
   row with an empty topic.
4. `004_role_hardening.sql` — closes the hole where anyone could
   self-assign the teacher role at sign-up (every new profile is now
   created as `student`, no matter what the sign-up request carried),
   adds `students.email` so a teacher can pre-create a student row that
   the trigger then links to the new profile, revokes the ability to
   update your own `profiles.role`, and adds the teacher-only
   `assignments` table behind "Tests & Assignments".
5. `005_study_plans.sql` — one table, `study_plans`, for the AI Study
   Planner (`src/pages/AiStudyPlanner.jsx` +
   `src/services/studyPlans.js`). Owner-only row-level security.

Confirm in **Table Editor** that the tables exist after each run.

## 3. Check auth settings

1. Open **Authentication** → **Providers** → **Email** and make sure it is enabled.
2. Decide on confirm-email:
   - **Confirm email ON** (default): after sign-up the user gets a confirmation email and must click it before they can sign in. The app shows "check your email to confirm it" in that case.
   - **Confirm email OFF**: sign-up signs the user straight in. Turn it off in **Authentication** → **Providers** → **Email** → "Confirm email" if you want the fastest demo flow.
3. No other provider is needed.

## 4. Copy the Supabase env vars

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

   Never commit `.env` (it is already in `.gitignore`). Never put the **service-role key** anywhere in this app — it bypasses row-level security, and no part of the app needs it at all.

## 5. Set the env vars in Vercel

1. Vercel dashboard → your Vercel project (the one deployed at
   `eliteforce-three.vercel.app`) → **Settings** → **Environment Variables**.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the same values, for **Production** (and Preview if you want preview deploys to connect too).
3. Add `NVIDIA_API_KEY` for the AI backend — see step 8. It is a
   server-only secret: never `VITE_`-prefixed, never in frontend code.
4. **Redeploy** (or push a commit) so the new build picks them up — Vite bakes env vars in at build time, so changing them without a redeploy does nothing.

## 6. Promote the first teacher (admin only)

Sign-up no longer grants the teacher role: every new account is created
as a student (migration 004). A school admin promotes a teacher by
running this SQL in the SQL Editor as `postgres`, with the teacher's
real sign-up email in place of the example:

```sql
update public.profiles set role = 'teacher' where email = 'teacher@school.in';
```

Demote back to student with the same shape:

```sql
update public.profiles set role = 'student' where email = 'teacher@school.in';
```

There is no teacher choice in the sign-up form and no way for a signed-in
user to change their own role — the app, the trigger and the RLS
policies all enforce that; only this admin SQL grants teacher access.

## 7. Verify the connected path

Run these once the project exists:

```bash
npm run dev
```

1. Open http://localhost:5175 — the sidebar **Account** panel should now say **"Connected to Supabase"** instead of "Demo mode".
2. **Create an account** (email + password of 8+ characters). It is created as a **student**. If confirm-email is on, click the link in the email first, then sign in.
3. Check **Table Editor → profiles**: your row is there with role `student`.
4. Promote that account with the SQL in step 6, then sign out and back in. The teacher pages in the sidebar **Teacher** group should now open; before promotion they show "Teacher-only page".
5. On **My Students**, add a student, then check **Table Editor → students** for the row. Add a test on **Tests & Assignments** and assign it.
6. Log a mistake from the Dashboard form. It should appear in the counts.
7. **Refresh the page.** The mistake must still be there — that is the persistence check. In **Table Editor → mistakes** you should see the row with the engine's classification in the `type` column.
8. Sign out, create a second account as a **student**, and link it to a student row first: put the student's sign-up email in that row's `students.email` column (Table Editor), then have the student sign up / sign in — the trigger in migration 004 links the new profile to the row (`profiles.student_id`). Confirm that student sees only their own rows.

## 8. AI (NVIDIA key)

1. Create a key at https://build.nvidia.com/ (sign in with NVIDIA, open any NIM model page → **Get API Key**). It starts with `nvapi-`.
2. Set it as the server-side secret `NVIDIA_API_KEY` in Vercel → your Vercel project → **Settings** → **Environment Variables** (Production + Preview), then redeploy. For local development it lives in `.env.local` (never committed) and is read by `api/nvidia.js` from `process.env` — it is **never** a `VITE_*` variable, because `VITE_*` vars are baked into the browser bundle.
3. Until the key is set, `/api/nvidia` answers 503 `AI_NOT_CONFIGURED` and the app shows "AI is not set up yet" — that is by design, not an error, and the deterministic chatbot keeps working.
4. Local note: `api/nvidia.js` is a Vercel serverless function — it does not run under plain `vite dev`. Test AI locally with `vercel dev`, or with a mocked `fetch` (the unit tests stub fetch; the E2E spec answers `/api/nvidia` with the function's documented 503 body).

## 9. If something goes wrong

- **"Demo mode" still shows:** the env vars are missing or wrong. Check `.env` is in the repo root, restart `npm run dev` (Vite only reads `.env` at startup), and check the URL looks like `https://<ref>.supabase.co`.
- **Sign-up fails with a database error:** the migration in step 2 did not run, or the `handle_new_user()` trigger is missing — re-run `supabase/migrations/001_init.sql` in the SQL editor and check for errors in its output.
- **Rows are invisible after sign-in:** a row-level security policy is blocking the read. In the SQL editor, run `select * from public.mistakes;` as the `postgres` role to confirm the row exists, then check the policies in **Authentication** → **Policies**.
- **"Invalid API key":** the anon key in `.env` does not match the project — re-copy it from **Project Settings** → **API**.
- **Teacher pages show "Teacher-only page" after promotion:** the promotion SQL in step 6 ran against a different email than the one used to sign up, or the user has not signed out and back in since the promotion (the profile is loaded at sign-in).

## What this setup deliberately does not do

- No student dashboard / goals / streaks / badges, no PDF reports or score predictions — out of scope for the AI transformation.
- The audit hash chain is still computed in the browser; server-side audit anchoring is a later phase (see `docs/upgrade-audit-and-plan.md`).
- The seeded demo data is NOT copied into Supabase automatically. Connected mode starts with empty tables — teachers add their own students and tests (Teacher pages) or insert rows in the Table Editor.

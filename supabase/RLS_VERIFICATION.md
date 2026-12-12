# RLS verification — migration 007

## What is verified, and what is not

`tests/rls-007.test.js` rehearses migrations 001–007, in order, on
embedded real Postgres (PGlite WASM, devDependency only — never in
the app bundle) with Supabase stubs: `auth` schema, `auth.users`,
`auth.uid()` reading `request.jwt.claim.sub`, `anon` /
`authenticated` / `service_role` (BYPASSRLS) roles, and Supabase's
default privileges (ALL on new public tables to anon+authenticated).
Behaviour checks run as `SET ROLE authenticated`/`anon` — never as
the table owner, which would bypass RLS. A canary test proves RLS
bites (owner sees 3 seeded mistakes, the student sees 1) before any
other assertion is trusted. It runs in the default `npm test`.

This is **not** live-Supabase verification. It cannot prove the real
project's roles/grants/auth schema, PostgREST behaviour, or real
sign-up flows. Those remain for the steps at the bottom.

## Defects the rehearsal found

1. **006 could not run on a fresh database (fixed by reordering
   006, 2026-12-12).** Its `parent_links`/`feedback` policies
   referenced `teacher_assignments` before the file created that
   table: `relation "public.teacher_assignments" does not exist`,
   and re-running hit the same wall. No live project had applied
   006, so the file was reordered (`teacher_assignments` first,
   note in-file) rather than worked around; the rehearsal now runs
   001–007 verbatim on a fresh database.
2. **Profiles UPDATE policy recursed (fixed in 007).** The WITH CHECK
   subqueried `profiles` itself → `infinite recursion detected in
   policy for relation "profiles"` on *every* profile update,
   including legitimate `display_name` changes (bug inherited from
   004). Fixed with the security-definer `own_profile_unchanged()`
   helper.
3. **`created_by` spoofing (fixed in 007).** A teacher could insert
   mistakes/performance_records for an accessible student with
   `created_by` set to another user, contradicting 007's own header.
   WITH CHECK now requires `created_by is null or = auth.uid()`.
4. **007 was not re-runnable (fixed in 007).** Three renamed
   policies were created without dropping the new names first.

## Behaviour confirmed by the rehearsal (27 tests)

- Student/teacher cannot insert `teacher_assignments` (admin-only);
  parent cannot insert `parent_links`.
- Student cannot insert/read/update/delete another student's
  mistakes, student row, or feedback; student/parent cannot create
  students, tests, or assignments (role checks bite).
- Teacher writes mistakes/feedback/assignments/performance only for
  assigned or self-created students; cannot read unassigned ones;
  assigned teacher reads `parent_links` for assigned students only.
- `anon` has no SELECT/INSERT on any of the 12 app tables and cannot
  call the helper functions.
- Profile owner cannot update `role`/`email`/`student_id`, can
  update `display_name`, cannot read/touch other profiles.
- Parent reads only the linked child's feedback and link row. By
  006 design parents get no raw mistakes/students access — if the
  parent dashboard needs more in connected mode, that is a policy
  addition to design, not a bug found here.
- Legitimate flows: student logs/updates own mistake (cannot move
  it to another student or rewrite its `code`); teacher writes for
  assigned/created students and pre-creates a student by email;
  student reads a test only with a mistake against it; owner-only
  tables stay owner-only; `ai_interactions` immutable; feedback
  500-char cap and TRUNCATE revocation bite; sign-up always creates
  a student (even with `role: teacher` metadata) and links a
  pre-created student row by email.
- `supabase/verify-007.sql` itself rehearses clean (all PASS,
  rollback leaves nothing).

Residual notes from static review (accepted, not fixed): a teacher
may delete their own `teacher_assignments` row; helper functions are
RPC-callable by authenticated users but only answer booleans about
the caller; size caps cover feedback/ai/custom_topics, not
mistakes/study_plans text; a teacher can still pre-claim a student
email (inherent to the 004 pre-create flow); RLS is not FORCEd, by
design, so admin SQL keeps working and the service-role key must
never ship to the browser.

## Remaining steps on the real project (Akshith)

1. Create the Supabase project (SUPABASE_SETUP.md step 1).
2. SQL Editor: run 001–007 in order.
3. Run `supabase/verify-007.sql` in the SQL Editor. Every row must
   say PASS. (It seeds and rolls back; nothing persists.)
4. Promote a real teacher/parent and assign/link per
   SUPABASE_SETUP.md, then sign in through the app as teacher,
   student, and parent and repeat the negative cases there
   (step 7) — this is the only check that covers PostgREST + real
   JWTs + the app's actual queries.
5. Dashboard → Advisors: confirm no RLS/security warnings remain.
6. Set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in Vercel.
   Never put the service-role key in any `VITE_` variable.

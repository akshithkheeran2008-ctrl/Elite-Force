# Elite Force — Upgrade audit & plan

Written 2026-12-11 as the Phase 1 implementation plan. The audit findings below
are condensed from the upgrade audit already done; nothing here is a new
finding. Severity is the auditor's judgement, kept as recorded.

## A. Audit findings

### A1. No auth; audit chain is client-only and forgeable

- **Severity: high.**
- Evidence: `src/context/AppContext.jsx` — `addMistake()` hardcodes
  `actor: 'teacher'` in the audit entry; there is no login anywhere in
  `src/` (no auth service, no auth context, no session).
- `src/services/audit.js` — the SHA-256 hash chain is built and verified
  entirely in the browser. Anyone with the page open can rewrite the log
  and recompute the chain, so the chain proves internal consistency only,
  not that the log was not tampered with. There is no key and no
  server-side copy.
- The hand-rolled SHA-256 in `src/services/audit.js` is tested only against
  one vector, `sha256('abc')` (`scripts/check.mjs`, section 0).

### A2. All state is in-memory; refresh loses logged mistakes

- **Severity: high.**
- Evidence: `src/context/AppContext.jsx:46-49` — `rawMistakes` and
  `auditLog` live in `useState`, seeded from `MISTAKES`
  (`src/data/index.js`). Nothing is persisted (no localStorage, no
  backend, no database). A page refresh drops every mistake logged in
  the session, including its audit entries.

### A3. No validation in `addMistake()`; bad input flows into profiles, KPIs and audit

- **Severity: high.**
- Evidence: `src/context/AppContext.jsx` — `addMistake()` trusts the form
  object as-is. NaN or negative `marksLost` / `timeTakenSec`, or a
  `studentId` / `subject` / `testId` / `topic` that does not exist in
  `src/data/index.js`, is classified, appended to state, and written to
  the audit log. Downstream, `src/services/profile.js` sums and ranks
  over whatever is in the log, so one bad entry corrupts KPIs, profiles
  and the audit trail together.

### A4. Length-based IDs can collide

- **Severity: medium.**
- Evidence: `src/context/AppContext.jsx` — new mistakes get
  `` `M-${String(rawMistakes.length + 1).padStart(3, '0')}` ``. Two
  entries logged after a deletion, a reload, or a merge of two logs can
  share an ID, and the audit log then refers to two different mistakes
  by the same code.

### A5. Zero try/catch in `src/`; no Error Boundary; one render error white-screens the app

- **Severity: medium.**
- Evidence: no `try/catch` anywhere under `src/`; `src/main.jsx` mounts
  `<App />` with no Error Boundary around it. Any render error in any
  page (for example a bad record reaching a component) unmounts the
  whole app to a blank page.

### A6. Hardcoded narratives go stale after adds

- **Severity: low (not fixed in this upgrade — see Phase notes).**
- Evidence: `src/pages/Dashboard.jsx`, `src/pages/Patterns.jsx`,
  `src/pages/Simulation.jsx` — narrative text (top topic, flagged
  patterns, simulation copy) is written for the seeded log. Logging new
  mistakes changes the numbers but not the prose, so the page can
  contradict itself. Left as-is in every phase below; fixing it means
  deriving the copy from the live analysis instead of hardcoding it.

### A7. No CI, no `vercel.json`; E2E is not in `verify`; mobile E2E spec is missing

- **Severity: low (not fixed in this upgrade — see Phase notes).**
- Evidence: repo root has no CI workflow and no `vercel.json`;
  `package.json` `verify` runs `check + test + lint + typecheck + build
  - check:budget`only.`e2e/elite-force.spec.js`exists but`npm run test:e2e`is not part of`verify`, and there is no mobile
    viewport E2E spec.

### A8. Accessibility backlog (Phase 5)

- **Severity: low (not fixed now — see Phase 5).**
- Evidence: `slate-500` body text measures 4.18:1 contrast (below the
  4.5:1 WCAG AA bar for normal text); tables in the pages have no
  `scope` / `caption`; the chatbot panel
  (`src/components/Chatbot.jsx`) has no focus trap. Tracked for Phase 5.

---

## B. The 5-phase plan

### Phase 1 — Backend + database (Supabase, auth, RLS, persistent records)

**Status: implemented 2026-12-11 (this change). Demo mode retained.**

- **Scope.** Supabase PostgreSQL as the system of record; Supabase Auth
  (email + password); row-level security on every table; the app's
  mistake log, students and tests persist in the database when a project
  is configured; when no Supabase config is present the app keeps
  running exactly as today on the seeded demo data (165 mistakes,
  360 marks lost, Aarav 30 mistakes / 73 marks).
- **Files touched.**
  - New: `supabase/migrations/001_init.sql` (tables, RLS, trigger),
    `src/services/supabase.js` (lazy client + `isSupabaseConfigured`),
    `src/services/auth.js` (sign up / in / out, validation helpers),
    `src/services/store.js` (demo vs connected load/save, mistake
    validation), `src/context/AuthContext.jsx` (AuthProvider, useAuth,
    RequireRole), `src/components/AuthPanel.jsx` (sign-in / sign-up UI),
    `SUPABASE_SETUP.md`, `docs/upgrade-audit-and-plan.md` (this file),
    `.env.example`, `tests/store.test.js`, `tests/auth.test.jsx`.
  - Changed: `package.json` + `package-lock.json`
    (`@supabase/supabase-js` pinned to `2.109.0` — the last 2.x that
    still supports Node >= 20; 2.110.0+ needs Node >= 22),
    `vite.config.js` (keep the Supabase SDK in its own lazy chunk so it
    is not in the entry bundle), `src/services/index.js`
    (`analyseAll` accepts an optional student list, defaulting to the
    seeded `STUDENTS`), `src/context/AppContext.jsx` (validation guard,
    connected-mode load/persist, error state), `src/App.jsx` (mount
    `AuthProvider` + `AuthPanel`), `src/components/AddMistakeForm.jsx`
    (async submit, save-error display).
- **Risks.** The Supabase SDK is a large dependency — the 128 KB gzip
  bundle budget is tight even with lazy loading (the budget script sums
  every chunk in `dist/assets`, lazy ones included). The connected path
  is **not** tested against a live project yet (none exists); see
  section C. Pages still read `STUDENTS` / `TESTS` / `studentName` /
  `testName` from `src/data/index.js`, so in connected mode a student
  created in Supabase shows as a raw UUID in page copy until Phase 3
  moves the roster into context. The audit chain stays client-side in
  Phase 1 (finding A1 is only partly addressed — see below).
- **Verification gates.** `npm run verify` passes (check + 47 existing
  tests + new store/auth tests + lint 0 errors + typecheck clean +
  build + bundle budget). Demo-mode numbers unchanged: 165 mistakes,
  360 marks lost, Aarav 30 / 73. New tests assert the migration SQL
  enables RLS on all five tables with a policy per table.
- **What A1–A4 become after Phase 1.** A2 fixed when configured
  (records persist in Postgres; refresh keeps them). A3 fixed
  (validation guard in `addMistake`, plus DB `CHECK` constraints).
  A4 fixed when configured (UUID primary keys + a UUID-derived human
  code; demo mode keeps sequential `M-166` codes because the existing
  app test pins that string). A1 is **not** fixed: auth now exists, but
  the audit hash chain is still computed in the browser with no
  server-side anchor. Server-side audit anchoring is a later phase
  (see Phase 5 notes).

### Phase 2 — Gemini AI via server-side functions

- **Scope.** AI insights (explain a student's error pattern in plain
  language, suggest what to practise next) powered by Google Gemini
  through a serverless function (Supabase Edge Function or a
  Netlify/Vercel function), following the AURA pattern: the key lives
  server-side only, the browser never sees it, and the function falls
  back to the deterministic engine when Gemini is unavailable.
  AI-generated text must be labelled as AI insight and kept visually
  distinct from the verified analytics (counts, sums, classifier
  verdicts), which are computed locally and never replaced by the model.
- **Files to touch (planned).** New `supabase/functions/ai-insight/`
  (or `api/gemini.js`), new `src/services/aiInsight.js` (client that
  calls the function, never the Gemini API directly), the Fix Plan page
  (AI suggestion section), `SUPABASE_SETUP.md` (Edge Function deploy
  steps + `GEMINI_API_KEY` secret, set via the Supabase CLI/dashboard,
  never in the repo).
- **Risks.** Model output can be wrong or stale; it must never
  overwrite engine numbers. Prompt-injection surface: student notes
  (`detail` field) are user text fed into a prompt — the function must
  treat them as data, not instructions. Cost/latency of the model call;
  rate-limit the function per user.
- **Verification gates.** `npm run verify` still passes; with no Gemini
  key configured the app behaves exactly as Phase 1; with a key, an AI
  suggestion appears on the Fix Plan page and is labelled as AI;
  a prompt containing an instruction in the `detail` field does not
  change the classifier verdict or any stored number.

### Phase 3 — Teacher portal

- **Scope.** Teacher-only pages: create/edit students, tests and
  assignments; class analytics across the teacher's own classes;
  individual student reports. Gated by the `RequireRole` guard added
  in Phase 1 (role comes from the `profiles` row). Teachers see and
  manage only rows they created (`created_by = auth.uid()`) or students
  linked to them — enforced by the RLS policies written in Phase 1.
- **Files to touch (planned).** New `src/pages/Teacher*.jsx`
  (students, tests, class analytics, student report), new
  `src/services/teacher.js` (CRUD through the store), `src/App.jsx`
  (teacher routes), `src/data/index.js` (stop importing the seeded
  roster in pages — read students/tests from `AppContext` instead, so
  connected-mode rosters render by name), the Phase 1 known limitation
  about UUIDs in page copy is fixed here.
- **Risks.** RLS is the only thing stopping one teacher seeing another
  teacher's class — every new query must be tested as both roles.
  Student/parent data is minors' school data: no export of full class
  lists, no public links.
- **Verification gates.** `npm run verify` passes; a second teacher
  account cannot list, read or edit the first teacher's students,
  tests or mistakes (verified by a test against the RLS policies or a
  live check); a student account is redirected away from teacher
  routes; demo mode still shows the seeded class.

### Phase 4 — Student experience

- **Scope.** Personal student dashboard (my mistakes, my top error
  type, my trend); weekly goals the student sets; progress tracking,
  streaks and badges for logging practice and fixing errors; practice
  recommendations derived from the student's own top topics (engine
  output, not a model). Students see only their own rows (RLS:
  `students.user_id = auth.uid()`, mistakes/performance via their
  `student_id`).
- **Files to touch (planned).** New `src/pages/Student*.jsx`
  (dashboard, goals, progress), new tables or columns for goals /
  streaks / badges (migration `002_student_experience.sql`), new
  `src/services/goals.js`, `src/App.jsx` (student routes).
- **Risks.** Streaks/badges are motivational, not measurement — they
  must never be presented as a score or a grade. Goal dates and
  progress need the same validation treatment as Phase 1 (finding A3).
  Scope creep: this is the phase most likely to grow; keep badges to a
  fixed, small set.
- **Verification gates.** `npm run verify` passes; a student sees only
  their own mistakes and goals; a teacher cannot earn or see student
  badges as if they were their own; demo mode unchanged.

### Phase 5 — Advanced analytics

- **Scope.** Subject trends over time, historical comparisons across
  tests/terms, improvement tracking per student, PDF reports
  (per-student and per-class), and score predictions. Predictions must
  state their assumptions in the UI (for example the fix-rate
  assumption already used by `src/services/simulate.js`) and be
  labelled as projections, not guarantees.
- **Files to touch (planned).** New `src/services/trends.js`,
  `src/services/report.js` (PDF generation), new pages for trends and
  reports, migration if predictions need stored snapshots. Also in this
  phase: the accessibility backlog from finding A8 (raise `slate-500`
  contrast to 4.5:1, `scope`/`caption` on tables, focus trap in the
  chatbot), the Error Boundary + try/catch hardening from finding A5,
  the stale-narrative fix from finding A6 (derive page copy from live
  analysis), and CI + `vercel.json` + E2E in `verify` + a mobile E2E
  spec from finding A7. Server-side audit anchoring (the remainder of
  finding A1): a server-side copy or signature of the audit chain so a
  rewritten browser log is detectable.
- **Risks.** Predictions are the easiest place to over-claim — every
  prediction ships with its stated assumptions and a confidence note.
  PDF generation is a new heavy dependency; watch the bundle budget
  (lazy-load it like the Supabase SDK). The A5/A6/A7/A8 work is
  deliberately deferred here because each touches many files and none
  of it blocks Phases 1–4.
- **Verification gates.** `npm run verify` passes including E2E once it
  is wired in; PDF report numbers match the on-screen numbers exactly;
  every prediction on screen names its assumptions; axe/lint checks
  pass on the changed pages.

---

## C. What Phase 1 needs from the user (cannot be done without him)

1. **A Supabase project he must create.** There is no project yet, so
   nothing in Phase 1 was tested against a live Supabase backend. He
   creates a free project at https://supabase.com/dashboard (or the
   Supabase CLI), then runs `supabase/migrations/001_init.sql` in the
   project's SQL editor, then enables Email auth in
   Authentication → Providers (note: confirm-email behaviour is his
   choice — see `SUPABASE_SETUP.md` step 4).
2. **Two env vars the project produces.** `VITE_SUPABASE_URL` (the
   project URL, `https://YOUR-PROJECT.supabase.co`) and
   `VITE_SUPABASE_ANON_KEY` (the publishable/anon key). He sets them in
   a local `.env` (never committed; `.env.example` shows the shape) and
   in Vercel → Project Settings → Environment Variables for the
   deployed site. Without both, the app stays in demo mode — that is
   by design, not an error.
3. **Verification he runs once the project exists** (exact commands in
   `SUPABASE_SETUP.md`): `npm run dev`, sign up as a teacher, log a
   mistake, refresh the page and confirm the mistake is still there.
   Until then, the connected path is code-reviewed and unit-tested
   only — the store tests stub the config, and no live sign-up, RLS
   check, or persistence check has been run.

**Never needed from him, and never to be put in a file or chat message:**
the service-role key. It bypasses RLS and must live only in a server
function if a later phase needs it. Phase 1 does not need it at all.

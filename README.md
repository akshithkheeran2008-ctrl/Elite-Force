# Elite Force — Learning from Failure: Mistake Analytics

**Try it live:** [eliteforce-three.vercel.app/#/dashboard](https://eliteforce-three.vercel.app/#/dashboard)

A mistake-analytics demo for students: classify every lost mark, find the
repeating error, and fix the top one first. Built for the problem statement
**"Learning from failure"** (mistake analytics).

> **Simulated demo data only.** 8 invented students, 6 subjects, 5 tests,
> 165 logged mistakes, 360 marks lost — generated deterministically from a seed, so every
> number in the app recomputes from the same log. No real students, no real
> marks. Without any setup the app runs in **demo mode** entirely in the
> browser; with a Supabase project and a NVIDIA Nemotron key (see
> [Setup](#setup-connected-mode) below) the same app persists real data and
> answers AI questions through a server-only function.

## The problem, mapped to the product

| What the problem asks for                                              | Where it lives in Elite Force                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Log mistakes with dates, marks lost, question/topic, time taken        | Class Overview mistake log + **Log a mistake** form — add, edit and delete your own logged mistakes (seeded rows are read-only), with custom subjects/topics you add inline                                                                                                                                                                     |
| Classify mistakes (conceptual / careless / time-pressure / misreading) | Rule-based `classifyMistake` in `src/services/classify.js`, with plain-language reasons for every verdict                                                                                                                                                                                                                                       |
| Per-student error profile                                              | **Error Profile** page: by type, by subject, by topic, repeat topics, per-test trend                                                                                                                                                                                                                                                            |
| Patterns and trends across the class                                   | **Patterns & Trends** page: flagged patterns, error-type mix, costliest topics, trend by test, improvement/trend analytics, and a **predictive estimate** for the next test — labelled an estimate, shown with its assumptions (straight-line trend of marks lost per test, continued one test ahead; not a measured score and not a guarantee) |
| A fix plan, not just a diagnosis                                       | **Fix Plan** page: top topics in order, each with a drill, sessions/week, and 70% recovery estimate                                                                                                                                                                                                                                             |
| Compare a student with the class                                       | **Compare** page: rank, gap vs class average, per-type and per-subject bars                                                                                                                                                                                                                                                                     |
| What-if: what happens if I fix my top error?                           | **Simulation** page: pick an error type and a fix rate (50/70/90%), see the projected score                                                                                                                                                                                                                                                     |
| Explainable, tamper-evident record                                     | **Audit Trail** page: SHA-256 hash-chained log in the AURA format, with verify + tamper demo                                                                                                                                                                                                                                                    |
| AI help, labelled as AI, grounded in the real log                      | **AI Solver**, **AI Tutor** and **AI Study Planner** pages, plus the **AI Mistake Analyzer** on the Error Profile page — see [AI surfaces](#ai-surfaces)                                                                                                                                                                                        |
| Three roles, each seeing only their own scope                          | **Student**, **Teacher** and **Parent** dashboards at `#/dashboard`, plus the teacher-only **Class Overview** (`#/class`) — see [Roles](#roles)                                                                                                                                                                                                 |

## The two patterns the data tells

The demo data is seeded with two coherent patterns, so the analytics has
something real to find:

- **Aarav Sharma (S01) — the conceptual Algebra repeater.** 30 mistakes,
  73 marks lost. His top error is **conceptual: 15 mistakes, 50.0% of his
  mistakes, 44 marks lost**. His top topic is **Algebra: 11 mistakes,
  33 marks lost**.
- **Diya Patel (S02) — careless sign errors under time pressure.** 30
  mistakes, 58 marks lost. Her top error is **time-pressure: 19 mistakes,
  63.3%, 36 marks lost**, concentrated in Algebra (10 mistakes, 20 marks).

## Worked example (verified by `npm run check`)

Fix Aarav's top error — conceptual — at the default 70% fix rate:

1. **Fix plan, step 1:** Algebra (Mathematics) — re-teach the concept from
   the basics, then 5 guided examples + 10 unaided questions, no timer.
   3 sessions/week for 2 weeks. **Recovers 23.1 of the 33 marks** lost on
   Algebra.
2. **Simulation:** fixing conceptual errors recovers **30.8 marks** —
   marks lost fall **73 → 42.2**, and his score rises **1127 → 1157.8 out of
   1200 (93.9% → 96.5%)**.
3. Class totals: **165 mistakes, 360 marks lost**; top error type
   conceptual (154 marks); costliest topic Algebra (57 marks).

## How classification works

Priority order — the first matching rule wins:

1. **Misreading** — the question was misread.
2. **Conceptual** — the student did not know the concept yet.
3. **Time-pressure** — flagged as rushed, or finished in ≤35% of the
   allocated time.
4. **Careless** — concept known, no rush, but a slip in execution
   (or nothing else recorded — medium confidence).

## Run it

Requires Node.js >= 20 (`engines` in `package.json`; developed on Node 24).

```bash
npm install
npm run dev        # http://127.0.0.1:5175
npm run verify     # engine checks + unit tests + lint + typecheck + build + bundle budget
npm run test:coverage
npm run test:e2e   # Playwright (Chromium); builds + serves the production build
```

Test counts change as the suite grows, so they are not hard-coded here —
run `npm run verify` and `npm run test:e2e` for the current numbers.
Note: `npm run verify` currently ends at the bundle-budget step, which
is a known failure (about 198 KB gzip against the 128 KB budget; see
[Deployment](#deployment)). The budget has not been raised to hide it.

## AI surfaces

Four NVIDIA Nemotron-powered surfaces, all labelled **AI-generated** with the model
name and the sentence "Check this against your numbers — the AI can be
wrong." The engine still computes every number, classification and fix
plan; the AI only explains, narrates or sequences them, and never
overwrites a number. The browser sends `{ task, inputs }` JSON to the
same-origin `/api/nvidia` endpoint and never sends a prompt string or an
API key — the key lives server-side only (see
[Setup](#setup-connected-mode)).

- **AI Solver** (`#/ai-solver`) — solve a question step by step, grounded
  in the selected student's recorded mistakes.
- **AI Tutor** (`#/ai-tutor`) — chat Q&A grounded only in the selected
  student's recorded history; with no recorded history it says so and
  teaches from first principles instead of inventing a past.
- **AI Study Planner** (`#/ai-planner`) — a day-by-day revision plan up to
  a future exam date, built around the student's weakest topics; plans
  persist (in memory in demo mode, in Supabase when connected).
- **AI Mistake Analyzer** (on the **Error Profile** page) — pick one of
  the student's mistakes and ask the AI why it happened and how to fix
  it, shown next to the engine's verified verdict.

Without a NVIDIA key every AI surface shows an honest **"AI is not set up
yet"** state with no dead button and no fake answer. The deterministic
**Elite Force Assistant** chatbot (below) never needed a key and is
unaffected. How the endpoint is guarded — and the optional app-token
flow — is covered under [Security](#security).

## Roles

> Don't just show students their marks. Show them why they lost marks and how they can improve.

`#/dashboard` is role-aware — the same URL shows a different dashboard
for each role, and every page is scoped to what that role may see.
Scoping lives in `src/services/access.js`
(`scopedStudentId` / `visibleStudentIds` / `canViewStudent` /
`filterMistakesForRole`) and is enforced on every page, not just the
dashboard: a student or parent never sees another student's name,
marks or feedback anywhere in the app.

- **Student — "My Dashboard".** Only the signed-in student's own
  mistakes, marks lost, error profile, fix plan and teacher feedback.
  Sidebar: Dashboard, Error Profile, Patterns & Trends, Fix Plan,
  Compare, Simulation, Audit Trail, AI Solver, AI Tutor, Study
  Planner. Demo login: username `123456789`, password `0000` (Aarav
  Sharma, S01 — 30 mistakes, 73 marks lost).
- **Teacher — "Teacher Dashboard".** Only the teacher's assigned
  students (in demo mode, the demo teacher is assigned all 8 seeded
  students). Class totals, the assigned-student
  table, the students who need attention, and a **Write feedback**
  composer (up to 500 characters per note). Sidebar: everything the
  student sees, plus the **Teacher** group — Class Overview (`#/class`,
  the old class-wide dashboard), My Students, Tests & Assignments,
  Class Analytics, Student Report. Demo login: username `teacher`,
  password `0000`.
- **Parent — "Parent Dashboard".** Only the linked child's progress,
  fix plan and teacher feedback — never another child, never the class.
  Sidebar: Dashboard, Error Profile, Patterns & Trends, Fix Plan, AI
  Solver, AI Tutor, Study Planner (no Compare, Simulation or Audit
  Trail — those are class-wide). Demo login: username `parent`,
  password `0000` (linked to Aarav Sharma, S01).

**Feedback.** A teacher writes feedback from the Teacher Dashboard
composer; it appears on that student's dashboard and on their
parent's dashboard (newest first), and each write appends a
`FEEDBACK_ADDED` entry to the audit trail. Seeded demo feedback
exists for Aarav (S01) and Diya (S02), both from the Demo Teacher. In
demo mode feedback is stored in the browser (`localStorage`); in
connected mode it lives in the `feedback` table (migration `006`).

**Signing in.** The gate has three role tabs (Student / Parent /
Teacher, default Student), each with the same two ways in — see
[Sign in at entry](#sign-in-at-entry). There is no teacher sign-up:
teacher accounts are granted by a school admin. **Signing out** (the
**Sign out** button in the sidebar Account panel) returns to the
sign-in screen; in demo mode no session is ever restored, so a fresh
load always shows the gate again.

## Teacher dashboard

The sidebar **Teacher** group holds four teacher-only pages, all computed
from the live mistake log:

- **My Students** — the teacher's roster; add a student (name + grade)
  or remove one (their logged mistakes go too). In demo mode the roster
  lives in app state, so a student added here appears on Dashboard,
  Compare and the other teacher pages in the same session.
- **Tests & Assignments** — create tests and assign them to students
  with a due date.
- **Class Analytics** — per-subject / per-type / per-topic totals, the
  trend across tests, the biggest gaps, and rule-based teaching
  recommendations labelled "from class data — Not AI".
- **Student Report** — one student's profile, fix plan, per-type
  simulations and class comparison.

Access rule: in **demo mode** the demo teacher login (username
`teacher`, password `0000`) opens the teacher pages against the seeded
class, with a visible "Demo mode — teacher view of seeded class" note.
Signing in as the demo student (`123456789` / `0000`) or the demo
parent (`parent` / `0000`) shows the "Teacher-only page" message
instead — the student and parent demo logins never grant teacher
access, and neither does a Gmail account (new accounts are always
students or parents). In **connected mode** only a signed-in user
whose profile role is `teacher` — and, for the dashboards, only their
assigned students — sees them; anyone else (a student, a parent, or
nobody signed in) gets a "Teacher-only page" message. New accounts are
always created as students — teacher access is granted by a school
admin with the SQL in `SUPABASE_SETUP.md`.

## Sign in at entry

The portal asks you to sign in before anything else renders. The login page stays until you sign in — it never skips ahead on its own. In demo mode there is no saved session: every fresh load shows the sign-in screen again, and you enter by typing your login.

- **Demo mode (no setup):** create an account with your own Gmail and a password you choose — the account lives in this browser only, is always a student, and the password is stored as a salted SHA-256 hash, never in plain text. Or enter with the demo login: type the username and password, then press **Sign in (demo)** — student `123456789` / `0000`, teacher preview `teacher` / `0000`, parent preview `parent` / `0000` (linked to Aarav Sharma, S01). The three role tabs (Student / Parent / Teacher) on the gate pick which demo login the form expects.
  - **Permissive Gmail sign-in:** with no registered account for the
    address, any address shaped `something@something` plus any
    password signs in for this visit only — as a student on the
    Student tab, or as a parent on the Parent tab (pick the linked
    child in the form). Nothing is persisted except the session: no
    account row, no password. A malformed address (`notanemail`,
    `@gmail.com`, `name@`) is rejected with "Enter a valid email
    address with @". A registered account still requires its stored
    password, and only signs in under its own role. A permissive
    student has no linked student record, so their dashboard says so
    honestly instead of showing a stranger's data.
- **Connected mode:** sign in or create an account with email + password through Supabase Auth. New accounts are always students; teacher and parent access is granted by a school admin (see `SUPABASE_SETUP.md`).

## Setup (connected mode)

Demo mode needs nothing. For persistence, accounts and AI, follow
[`SUPABASE_SETUP.md`](SUPABASE_SETUP.md) (Supabase project + migrations
`001`–`007`, run in order on a fresh project) and set these environment
variables — locally in `.env` (never committed), on Vercel in Project
Settings → Environment Variables (Production + Preview), or the Netlify
equivalent — then redeploy (Vite bakes `VITE_*` vars in at build time):

| Variable                                              | Required?           | Where it lives                                                                                                                     |
| ----------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`                                   | Connected mode only | Browser bundle (public project URL)                                                                                                |
| `VITE_SUPABASE_ANON_KEY`                              | Connected mode only | Browser bundle (anon/publishable key; RLS is the protection)                                                                       |
| `NVIDIA_API_KEY`                                      | AI features only    | **Server-side only** — read by `api/nvidia.js` from `process.env`; never `VITE_`-prefixed, never in frontend code                  |
| `AI_TOKEN_SECRET`                                     | Optional            | **Server-side only** (Vercel + Netlify), at least 16 characters — enables the app-token flow, see [Security](#security)            |
| `SUPABASE_JWT_SECRET`                                 | Optional            | **Server-side only** — verifies real Supabase user JWTs; do not set it alone before a client sends JWTs, see [Security](#security) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional            | **Server-side only** — distributed rate limiting; not active until both are set                                                    |

```env
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR-ANON-KEY
NVIDIA_API_KEY=YOUR-NVIDIA-KEY
# Optional, server-side only:
# AI_TOKEN_SECRET=YOUR-LONG-RANDOM-SECRET
```

The service-role key is never used by this app and must never be put in
a `VITE_*` variable or anywhere else in it — it bypasses row-level
security.

## Security

- **Row-level security.** Migrations `001`–`007` in
  `supabase/migrations/`; `007_security_hardening.sql` adds role-checked
  RLS (teacher policies check `profiles.role`, `teacher_assignments` is
  admin-written only, identity columns are frozen). Migration 007 was
  **rehearsed on embedded Postgres** via `tests/rls-007.test.js`
  (migrations 001–007 run in order on PGlite with Supabase stubs). That
  is **not** live verification — there is no live Supabase project yet.
  See [`supabase/RLS_VERIFICATION.md`](supabase/RLS_VERIFICATION.md) and
  run `supabase/verify-007.sql` after the migrations on a real project
  (every row must read PASS). In connected mode a teacher writes only
  for students assigned to them or created by them.
- **Security headers / CSP.** `vercel.json` and `netlify.toml` ship the
  same header set: a Content-Security-Policy with `script-src 'self'`,
  `frame-ancestors 'none'`, `nosniff`, a strict referrer policy, and
  camera/microphone/geolocation denied.
- **AI endpoint guards.** `/api/nvidia` checks same-host
  `Origin`/`Referer` + `Sec-Fetch-Site`, requires JSON, caps the body
  size (16 KiB), allowlists request fields, and applies a per-IP rate
  limit (60 requests / 10 minutes, in-memory per warm serverless
  instance by default — best-effort friction, not a quota guarantee).
- **AI API auth (optional app tokens).** Set `AI_TOKEN_SECRET`
  (≥16 characters, server-side only, on Vercel and Netlify) and the
  server issues short-lived (10-minute) HMAC-signed app tokens from
  `/api/token`; `/api/nvidia` then requires one. Unset, the endpoint
  keeps its open demo behaviour. Honest limit: an app token proves the
  request came through this app recently and that issuance was
  rate-limited — it does **not** prove user identity, since anyone can
  load the app and be issued a token.
- **Real user JWTs (optional).** `SUPABASE_JWT_SECRET` makes the
  endpoint verify Supabase access tokens (HS256 signature, expiry,
  audience). Warning: do not set it alone before a client actually
  sends JWTs — demo mode has none, so AI would break with 401s. When
  both secrets are set, either valid credential passes.
- **Distributed rate limiting (optional).** Setting both
  `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` moves the
  per-IP limit into Upstash Redis so all serverless instances count
  together. It is not active until both are set; on a store error it
  falls back to the in-memory limiter.

## Deployment

The app is deployed on Vercel at
[eliteforce-three.vercel.app/#/dashboard](https://eliteforce-three.vercel.app/#/dashboard).
`api/nvidia.js` and `api/token.js` are Vercel serverless functions: they
run on Vercel, not under plain `vite dev`, so local AI testing needs
`vercel dev` or a mocked `fetch` (the unit tests use a stubbed fetch;
the E2E specs answer `/api/nvidia` with the real function's documented
503 `AI_NOT_CONFIGURED` body). The same handlers ship as Netlify
functions in `netlify/functions/nvidia.js` and
`netlify/functions/token.js` (with `/api/nvidia` and `/api/token`
rewrites in `netlify.toml`) if the deploy target ever changes.

**Deploy gate.** Every Vercel and Netlify deploy runs the engine checks
(`npm run check`), unit tests (`npm test`), lint and typecheck before
building (`buildCommand` in `vercel.json`, `[build] command` in
`netlify.toml`). If any step fails, the deploy fails and the previous
version stays live. Two checks are deliberately excluded from the gate:
the bundle budget (a known overage — about 198 KB gzip against the
128 KB budget in `scripts/check-bundle-budget.mjs`, not hidden and not
fixed by raising the budget; it would block every deploy) and E2E
(needs a browser download; it belongs in CI, not the deploy build).

**GitHub Actions CI (prepared, not yet added).** A workflow is prepared
at `.github/workflows/ci.yml`. It is not on GitHub yet because the
integration cannot write workflow files; add it whenever via the GitHub
web UI: **Add file → Create new file →** path
`.github/workflows/ci.yml` **→** paste the file's contents **→** commit
to `main`. Once added, CI runs on pushes to `main` and pull requests:
engine checks, unit tests, lint, typecheck, build and E2E — everything,
including the bundle-budget step, which is non-blocking
(`continue-on-error`) while the known overage stands, so it stays
visible in the log without failing the run. CI needs no secrets (demo
mode; the E2E specs mock `/api/nvidia`).

## Dataset

The seeded demo data is visible as a dataset in [`dataset/`](dataset/) — generated from the app's own data, never hand-typed:

- [`elite-force-dataset.json`](dataset/elite-force-dataset.json) — students, subjects, tests, topics, and all 165 mistakes with their classified error type.
- [`elite-force-dataset.csv`](dataset/elite-force-dataset.csv) — one row per mistake, for spreadsheets and analysis.
- [`dataset/README.md`](dataset/README.md) — schema, the two baked-in patterns (Aarav's Algebra, Diya's time pressure), and how classification works.

Regenerate after any change to the seed data with `npm run export:dataset` (or `node scripts/export-dataset.mjs`).

## Project layout

```
dataset/
  elite-force-dataset.json   generated dataset (165 mistakes + roster)
  elite-force-dataset.csv    one row per mistake
  README.md                  schema + patterns
src/
  data/index.js        seeded deterministic demo data (8 students, 6 subjects, 5 tests)
  services/
    classify.js        rule-based classifier + reasons
    profile.js         errorProfile, filterMistakes, trendByTest
    fixPlan.js         prioritised fix plan (70% recovery estimate)
    compare.js         student vs class average + rank
    simulate.js        what-if simulation (50/70/90% fix rates)
    audit.js           pure-JS SHA-256 + hash-chained audit log
    chatbot.js         deterministic assistant answers (no AI service)
    trends.js          period comparison + per-student improvement
    index.js           analyseAll — one classified log drives every view
    store.js           demo vs Supabase load/save + validation (mistakes,
                       students, tests, assignments, custom taxonomy)
    teacher.js         teacher dashboard services (students, tests,
                       assignments, class aggregates, student report)
    aiPrompts.js       versioned NVIDIA prompt builders (server composes
                       prompts; the browser sends only { task, inputs })
    aiClient.js        same-origin /api/nvidia client + AIError
    aiStore.js         AI interaction logging (truncated input summaries)
    studyPlans.js      study-plan persistence (demo memory / Supabase)
    access.js          role scoping: scopedStudentId, visibleStudentIds,
                       canViewStudent, filterMistakesForRole
    feedback.js        teacher feedback (seeded demo entries + localStorage
                       in demo mode, `feedback` table when connected)
    demoAuth.js        the three demo logins (student / teacher / parent)
    localAccounts.js   demo-mode local accounts + permissive Gmail sign-in
    auth.js            Supabase Auth wrapper (connected mode)
    supabase.js        lazy Supabase client (demo mode never downloads it)
  context/AppContext.jsx   client state: mistakes + audit log + add/edit/
                       delete mistake + custom taxonomy + teacher-managed
                       students/tests/assignments
  context/AuthContext.jsx  session + profile + RequireRole guard
  components/          shared panels/stat cards/bars + AddMistakeForm + Chatbot
  components/ai/       AiAnswer (labelled AI output) + aiHelpers
  pages/               Dashboard (Class Overview, #/class, teacher-only),
                       StudentDashboard / TeacherDashboard /
                       ParentDashboard (role-aware #/dashboard),
                       roleDashboardShared.jsx, ErrorProfile, Patterns,
                       FixPlan, Compare, Simulation, AuditTrail,
                       AiSolver, AiTutor, AiStudyPlanner,
                       TeacherStudents, TeacherTests, TeacherAnalytics,
                       TeacherStudentReport
                       (hash routing, #/dashboard …)
  teacherRoutes.js     TEACHER_ROUTES + TeacherGate (teacher-only pages)
api/nvidia.js          Vercel serverless NVIDIA Nemotron proxy (NVIDIA_API_KEY
                       server-only; netlify/functions/nvidia.js is the
                       Netlify adapter for the same handler)
api/token.js           app-token issuance (POST /api/token; Netlify adapter
                       in netlify/functions/token.js)
supabase/migrations/   001_init.sql, 002_ai_interactions.sql,
                       003_custom_taxonomy.sql, 004_role_hardening.sql,
                       005_study_plans.sql, 006_parents_feedback.sql
                       (parent_links + feedback + teacher_assignments),
                       007_security_hardening.sql (role-checked RLS)
supabase/              RLS_VERIFICATION.md (what the embedded-Postgres
                       rehearsal does and does not prove) +
                       verify-007.sql (run on the real project; all PASS)
.github/workflows/     ci.yml — prepared GitHub Actions CI (add via the
                       GitHub web UI; see Deployment)
scripts/check.mjs      headless verification incl. the worked example above
scripts/check-bundle-budget.mjs   gzip budget: 128 KB total, 85 KB max chunk
e2e/                   Playwright specs (demo mode, production preview build):
                       elite-force.spec.js, login-gate.spec.js,
                       ai-transformation.spec.js, roles.spec.js,
                       chatbot.spec.js
tests/                 Vitest unit/component tests, incl. rls-007.test.js
                       (migration 001–007 rehearsal on embedded Postgres)
```

## Assistant chatbot

A floating **Elite Force Assistant** (bottom-right) is on every page. It
answers from the deterministic engine — no AI service, no API key, no
network call. Ask about a student ("Aarav Sharma"), who loses the most
marks, a subject ("Mathematics"), a topic ("Algebra"), a fix plan
("Fix plan for Diya"), a comparison ("Compare Aarav"), or a simulation
("What if Aarav fixes conceptual errors?"). It knows who is signed in
("my weak subjects", "my Pre-Board score", "what did the teacher say
about me?" resolve to the signed-in student or linked child), remembers
the conversation (a follow-up about "his Algebra mistakes" still means
the student just named), and enforces role privacy: a student or parent
asking about the class or another student gets a redirect, never the
other student's numbers; teachers keep class-wide answers. Every number
comes from the live mistake log.

The panel is a white card on the dark theme, with dark text, blue sender
bubbles and grey reply bubbles. Its default size is
`min(80dvh, 720px)` tall × `min(94vw, 400px)` wide. Drag it by the
header to move it anywhere on screen; double-click / double-tap the
header (or the maximise button) to grow it to a big view showing the
full chat, and again to shrink it back. Escape closes it.

## Stack

React 19 + Vite + Tailwind CSS v4, lucide-react, Vitest, ESLint, Prettier,
Playwright; Node.js >= 20 (developed on Node 24). Vibrant theme (Prussian
blue surfaces, neon accents, stat cards, sidebar, glass panels, mono data
font), same family as AURA / MediStock. In demo mode the whole demo runs
from the seeded log in the browser; with setup, Supabase (Postgres +
Auth, migrations `001`–`007`) persists real records and the Vercel
serverless function `api/nvidia.js` answers AI requests through NVIDIA
Nemotron with a server-only key — see [Setup](#setup-connected-mode).

## Remaining

- **GitHub Actions CI:** add the prepared `.github/workflows/ci.yml`
  via the GitHub web UI (steps under [Deployment](#deployment)).
- **Connected mode is not live-verified:** no live Supabase project
  exists yet, so sign-up, RLS on the real project and persistence are
  rehearsed/unit-tested only — see `SUPABASE_SETUP.md` and
  [`supabase/RLS_VERIFICATION.md`](supabase/RLS_VERIFICATION.md).
- **Bundle budget:** about 198 KB gzip against the 128 KB budget — a
  known overage, deliberately not hidden by raising the budget (see
  [Deployment](#deployment)).
- Deployed on Vercel at
  [eliteforce-three.vercel.app/#/dashboard](https://eliteforce-three.vercel.app/#/dashboard)
  (see [Deployment](#deployment)).

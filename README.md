# Elite Force — Learning from Failure: Mistake Analytics

**Try it live:** [eliteforce-three.vercel.app/#/dashboard](https://eliteforce-three.vercel.app/#/dashboard)

A mistake-analytics demo for students: classify every lost mark, find the
repeating error, and fix the top one first. Built for the problem statement
**"Learning from failure"** (mistake analytics).

> **Simulated demo data only.** 8 invented students, 6 subjects, 5 tests,
> 165 logged mistakes — generated deterministically from a seed, so every
> number in the app recomputes from the same log. No real students, no real
> marks. Without any setup the app runs in **demo mode** entirely in the
> browser; with a Supabase project and a NVIDIA key (see
> [Setup](#setup-connected-mode) below) the same app persists real data and
> answers AI questions through a server-only function.

## The problem, mapped to the product

| What the problem asks for                                              | Where it lives in Elite Force                                                                                                                                          |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Log mistakes with dates, marks lost, question/topic, time taken        | Dashboard mistake log + **Log a mistake** form — add, edit and delete your own logged mistakes (seeded rows are read-only), with custom subjects/topics you add inline |
| Classify mistakes (conceptual / careless / time-pressure / misreading) | Rule-based `classifyMistake` in `src/services/classify.js`, with plain-language reasons for every verdict                                                              |
| Per-student error profile                                              | **Error Profile** page: by type, by subject, by topic, repeat topics, per-test trend                                                                                   |
| Patterns and trends across the class                                   | **Patterns & Trends** page: flagged patterns, error-type mix, costliest topics, trend by test                                                                          |
| A fix plan, not just a diagnosis                                       | **Fix Plan** page: top topics in order, each with a drill, sessions/week, and 70% recovery estimate                                                                    |
| Compare a student with the class                                       | **Compare** page: rank, gap vs class average, per-type and per-subject bars                                                                                            |
| What-if: what happens if I fix my top error?                           | **Simulation** page: pick an error type and a fix rate (50/70/90%), see the projected score                                                                            |
| Explainable, tamper-evident record                                     | **Audit Trail** page: SHA-256 hash-chained log in the AURA format, with verify + tamper demo                                                                           |
| AI help, labelled as AI, grounded in the real log                      | **AI Solver**, **AI Tutor** and **AI Study Planner** pages, plus the **AI Mistake Analyzer** on the Error Profile page — see [AI surfaces](#ai-surfaces)               |
| Teacher view of the class                                              | **Teacher** pages (My Students, Tests & Assignments, Class Analytics, Student Report) — see [Teacher dashboard](#teacher-dashboard)                                    |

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

```bash
npm install
npm run dev        # http://127.0.0.1:5175
npm run verify     # check + tests + lint + typecheck + build + bundle budget
npm run test:coverage
npm run test:e2e   # Playwright (Chromium); builds + serves the production build
```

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
unaffected.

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

Access rule: in **demo mode** nobody signed in sees the pages as the
demo teacher with the seeded class and a visible "Demo mode — teacher
view of seeded class" note. Signing in with the demo login
(username `123456789`, password `0000`) signs in as a **student**,
so teacher pages then show the "Teacher-only page" message — the demo
login never grants teacher access. In **connected mode** only a
signed-in user whose profile role is `teacher` sees them; anyone else
(a student, or nobody signed in) gets a "Teacher-only page" message.
New accounts are always created as students — teacher access is granted
by a school admin with the SQL in `SUPABASE_SETUP.md`.

## Sign in at entry

The portal asks you to sign in before anything else renders. The login page stays until you sign in — it never skips ahead on its own. In demo mode there is no saved session: every fresh load shows the sign-in screen again, and you enter by typing your login.

- **Demo mode (no setup):** create an account with your own Gmail and a password you choose — the account lives in this browser only, is always a student, and the password is stored as a salted SHA-256 hash, never in plain text. Or enter with the demo login: type the username and password, then press **Sign in (demo)** — student `123456789` / `0000`, teacher preview `teacher` / `0000`.
- **Connected mode:** sign in or create an account with email + password through Supabase Auth. New accounts are always students; teacher access is granted by a school admin.

## Setup (connected mode)

Demo mode needs nothing. For persistence, accounts and AI, follow
`SUPABASE_SETUP.md` (Supabase project + migrations `001`–`005`) and set
these environment variables — locally in `.env` (never committed), on
Vercel in Project Settings → Environment Variables (Production + Preview),
then redeploy (Vite bakes `VITE_*` vars in at build time):

```env
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR-ANON-KEY
NVIDIA_API_KEY=YOUR-GEMINI-KEY
```

`NVIDIA_API_KEY` is server-only: it is read by `api/nvidia.js` from
`process.env`, never has a `VITE_` prefix, and never appears in frontend
code. The service-role key is never used by this app and must never be
put anywhere in it.

## Deployment

The app is deployed on Vercel at
[eliteforce-three.vercel.app/#/dashboard](https://eliteforce-three.vercel.app/#/dashboard).
`api/nvidia.js` is a Vercel serverless function: it runs on Vercel, not
under plain `vite dev`, so local AI testing needs `vercel dev` or a
mocked `fetch` (the unit tests use a stubbed fetch; the E2E spec answers
`/api/nvidia` with the real function's documented 503
`AI_NOT_CONFIGURED` body). The same handler ships as a Netlify function
in `netlify/functions/nvidia.js` if the deploy target ever changes.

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
  context/AppContext.jsx   client state: mistakes + audit log + add/edit/
                       delete mistake + custom taxonomy + teacher-managed
                       students/tests/assignments
  context/AuthContext.jsx  session + profile + RequireRole guard
  components/          shared panels/stat cards/bars + AddMistakeForm + Chatbot
  components/ai/       AiAnswer (labelled AI output) + aiHelpers
  pages/               Dashboard, ErrorProfile, Patterns, FixPlan, Compare,
                       Simulation, AuditTrail, AiSolver, AiTutor,
                       AiStudyPlanner, TeacherStudents, TeacherTests,
                       TeacherAnalytics, TeacherStudentReport
                       (hash routing, #/dashboard …)
  teacherRoutes.js     TEACHER_ROUTES + TeacherGate (teacher-only pages)
api/nvidia.js          Vercel serverless NVIDIA Nemotron proxy (NVIDIA_API_KEY
                       server-only; netlify/functions/nvidia.js is the
                       Netlify adapter for the same handler)
supabase/migrations/   001_init.sql, 002_ai_interactions.sql,
                       003_custom_taxonomy.sql, 004_role_hardening.sql,
                       005_study_plans.sql
scripts/check.mjs      headless verification incl. the worked example above
scripts/check-bundle-budget.mjs   gzip budget: 128 KB total, 85 KB max chunk
e2e/                   Playwright specs (demo mode, production preview build)
```

## Assistant chatbot

A floating **Elite Force Assistant** (indigo sparkle button, bottom-right) is
on every page. It answers from the deterministic engine — no AI service, no
API key, no network call. Ask about a student ("Aarav Sharma"), who loses the
most marks, a subject ("Mathematics"), a topic ("Algebra"), a fix plan
("Fix plan for Diya"), a comparison ("Compare Aarav"), or a simulation
("What if Aarav fixes conceptual errors?"). Every number comes from the live
mistake log.

The panel is a white card on the dark theme, with dark text, blue sender
bubbles and grey reply bubbles. Drag it by the header to move it anywhere on
screen; double-tap / double-click the header (or the maximise button) to grow
it to a big view showing the full chat, and again to shrink it back. Escape
closes it.

## Stack

React 19 + Vite + Tailwind CSS v4, lucide-react, Vitest, ESLint, Prettier,
Playwright. Dark audit-page theme (stat cards, sidebar, glass panels, mono
data font), same family as AURA / MediStock. In demo mode the whole demo
runs from the seeded log in the browser; with setup, Supabase (Postgres +
Auth, migrations `001`–`005`) persists real records and the Vercel
serverless function `api/nvidia.js` answers AI requests with a server-only
NVIDIA key — see [Setup](#setup-connected-mode).

## Remaining

- **Repository push:** no repo has been supplied yet. When one is, push this
  folder as its own repository (do not merge it into AURA or MediStock).
  (Unverified from this checkout, which is not a git repo — the live
  deployment below does not by itself confirm a repository.)
- Deployed on Vercel at
  [eliteforce-three.vercel.app/#/dashboard](https://eliteforce-three.vercel.app/#/dashboard)
  (see [Deployment](#deployment)).

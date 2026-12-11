# Elite Force — AI Transformation Plan

Written 2026-12-11. This is the implementation plan for turning the
Phase 1 Elite Force app (Supabase-backed demo with a deterministic engine)
into the AI-assisted product in the transformation brief: real user input,
four NVIDIA Nemotron-powered AI surfaces, performance intelligence on real data, a
teacher dashboard, and hardened database security — without breaking the
engine, the audit trail, the deterministic chatbot, or demo mode.

Status of this document: **plan only**. It changes no code. It builds on
`docs/upgrade-audit-and-plan.md` (the Phase 1 audit + 5-phase plan, still
the record for findings A1–A8) and **supersedes its Phases 2–5** where this
plan says so. Where the two disagree, this document wins for the AI
transformation; the old plan's Phase 1 record is not rewritten.

How to read it: §1–§4 are the ground truth (what exists, what is blocked,
what Phase 1 got wrong). §5 is the feature-by-feature build spec — each
feature states scope, files, data model, prompt summary, risks, and its
verification gate. §6 is the four prompt sketches. §7–§9 are the
cross-cutting rules (security, bundle, tests). §10 is the delivery order
and the end state. §11 lists what this plan deliberately does not do.

Conventions used throughout:

- **Engine** = `src/services/` deterministic code (classify, profile,
  fixPlan, compare, simulate, audit, chatbot). Engine numbers are facts.
- **AI output** = text from NVIDIA Nemotron via the server function. AI output is
  commentary on engine facts, never a replacement for them.
- **Demo mode** = no Supabase config. The seeded dataset runs entirely in
  the browser, exactly as today.
- **Connected mode** = Supabase configured and a user signed in. Records
  live in Postgres.
- **Verified numbers** below were counted from the files in this checkout
  on 2026-12-11 (test counts by counting `test()` calls; bundle and
  coverage numbers are the values recorded in Phase 1 / the stored
  coverage report — the build was **not** re-run for this plan, so treat
  the bundle figure as the last recorded value, not a fresh measurement).

---

## 1. Current state snapshot

### 1.1 What exists now

| Area | State |
| --- | --- |
| Stack | React 19 + Vite + Tailwind v4, hash routing, `lucide-react` icons. No backend framework; serverless functions live in `api/` (Vercel convention). |
| Pages (7) | Dashboard, Error Profile, Patterns & Trends, Fix Plan, Compare, Simulation, Audit Trail. All eagerly imported in `src/App.jsx`. |
| Engine | `src/services/` — `classify.js` (4-type rule classifier, priority misreading → conceptual → time-pressure → careless), `profile.js`, `fixPlan.js` (70% recovery, `FIX_RATE = 0.7`), `compare.js`, `simulate.js` (1200 total possible marks), `audit.js` (hand-rolled SHA-256 + hash chain), `chatbot.js` (deterministic assistant, no AI service), `index.js` (`analyseAll` — one classified log drives every view). |
| State | `src/context/AppContext.jsx` (mistakes + audit log + `addMistake`), `src/context/AuthContext.jsx` (session + profile + `RequireRole`). |
| Demo data | 8 students, 6 subjects, 5 tests, **165 mistakes, 360 marks lost**, deterministic seed (`mulberry32(20261211)`). Aarav Sharma (S01): 30 mistakes / 73 marks; conceptual 15 mistakes / 50.0% / 44 marks; Algebra 11 / 33. Diya Patel (S02): 30 / 58; time-pressure 19 / 63.3% / 36. Top error type conceptual (154 marks); costliest topic Algebra (57 marks). Worked example: fixing Aarav's conceptual errors at 70% recovers 30.8 marks — 73 → 42.2 lost, score 1127 → 1157.8 / 1200 (93.9% → 96.5%). |
| Chatbot | Floating "Elite Force Assistant" on every page. Deterministic answers from the engine (profiles, worst student, fix plan, compare, simulation, subject/topic/trend/summary). Live-verified 2026-12-11 (white panel, blue sender bubbles, drag, double-click maximise). No AI service, no key, no network call. |
| Supabase (Phase 1) | `supabase/migrations/001_init.sql` — 5 tables (`profiles`, `students`, `tests`, `mistakes`, `performance_records`), RLS on all five, `handle_new_user()` trigger. `src/services/supabase.js` (env-only config, lazy SDK import), `auth.js` (email + password, `sanitizeText`), `store.js` (demo vs connected load/save, `validateMistakeInput`), `AuthPanel.jsx`. |
| Tests | **78 unit/integration tests** across 5 files, counted from this checkout: `tests/engine.test.js` 30, `tests/chatbot.test.jsx` 13, `tests/store.test.jsx` 23, `tests/auth.test.jsx` 8, `tests/app.test.jsx` 4. Recorded as 78/78 passing at Phase 1 commit `20ebcb24`. Plus `scripts/check.mjs` (headless engine checks: SHA-256 vector, dataset shape, Aarav worked example, simulation identities, audit-chain tamper detection, determinism) and **6 Playwright E2E tests** in `e2e/elite-force.spec.js` (dashboard totals, hash navigation, sidebar clicks, audit tamper demo, log-a-mistake → M-166, simulation worked example). E2E is **not** part of `npm run verify`. |
| Coverage gates | `vite.config.js` thresholds: lines 80, functions 74, branches 67, statements 79. Last stored coverage report (`coverage/` in repo, chatbot-commit era): lines 90.31%. |
| Bundle | **Last recorded: 142.3 KB total gzip vs the 128 KB budget — `npm run check:budget` FAILS, so `npm run verify` is red at its last step.** Supabase lazy chunk 50.2 KB; demo initial load 92.1 KB. Max-chunk budget 85 KB. See §8. |
| Deploy | Live at `https://eliteforce-three.vercel.app/#/dashboard` (per README). No `vercel.json`, no CI workflow (findings A7, still open). |

### 1.2 What does NOT exist yet (checked 2026-12-11)

- No `api/` directory, no `api/nvidia.js`, no `src/services/aiPrompts.js`,
  no `src/services/aiClient.js`, no `supabase/migrations/002_*`. Any
  parallel work creating those files is new work against this plan, not
  work this plan can verify — the file lists in §5 are the target state.
- No edit/delete for mistakes. No custom subjects/topics. No student or
  test management UI. No teacher pages. No student dashboard/goals.
- No AI anywhere in the app. No NVIDIA key in the repo, in `.env.example`,
  or in any deployment config this checkout can see.
- No Error Boundary (`src/main.jsx` mounts `<App />` bare — finding A5).
- No server-side audit anchoring (finding A1, remainder). The audit chain
  is still computed entirely in the browser in both modes.

---

## 2. Phase 1: delivered vs promised (drift)

Phase 1 (commit `20ebcb24`) delivered what its plan promised, with the
exceptions below. The exceptions matter because the transformation brief
assumes connected mode works end to end — it does not, in the UI.

| Promised in the old plan | Actual state | Impact on this transformation |
| --- | --- | --- |
| Records persist in Postgres when configured; refresh keeps them | True at the `store.js` layer (`loadRecords`, `saveMistake`). **But see the next row.** | The data layer is sound. The UI layer is not. |
| "Log a mistake" works in connected mode | **Broken in the UI.** `src/components/AddMistakeForm.jsx` imports `STUDENTS`, `TESTS`, `TOPICS` directly from seeded `src/data/index.js` and defaults to student `S01` / test `T5`. `AppContext.addMistake` validates against the **connected** roster (Supabase UUIDs) via `validateMistakeInput`. A seeded `S01` fails validation with "Unknown student: S01." in connected mode, so the form cannot log anything against real rows. | **Phase A must fix this before any AI feature that depends on real data.** The form (and every roster dropdown) must read students/tests/topics from `AppContext`, never from `src/data/index.js`. |
| "Pages still read STUDENTS / TESTS from data — UUIDs show in page copy until Phase 3" | Worse than stated. It is not only page copy: `src/services/compare.js` builds its class average from hardcoded seeded `STUDENTS`, `src/services/chatbot.js` resolves every student/subject/topic from seeded data (`findStudent`, `studentById`, `worstStudentAnswer`, `errorTypeAnswer`), and `src/pages/FixPlan.jsx` passes seeded `STUDENTS` to its `StudentSelect`. In connected mode the Compare page, the chatbot, and the Fix Plan student picker all answer about the **seeded class**, not the real one. Only `analyseAll` accepts a roster parameter. | Phase A: `compareStudent` and the chatbot must accept the live roster (same pattern as `analyseAll` — optional parameter defaulting to seeded data, so demo behaviour is unchanged). This is a justified engine change, not a rewrite. |
| Validation guard in `addMistake` (finding A3) | Delivered (`validateMistakeInput` + DB `CHECK`s). Note the guard's topic rule — `TOPICS[subject]` from seeded data — is exactly what blocks custom topics; it must become taxonomy-aware (§5.1). | — |
| UUID codes in connected mode (finding A4) | Delivered (`makeConnectedCode`, `M-<8 hex>`). Demo keeps sequential `M-166` codes because the app/E2E tests pin that string. | Keep. New edit/delete flows must preserve code stability: a mistake's `code` never changes on edit. |
| Auth exists | Delivered, **but with a self-assigned teacher role**: `AuthPanel.jsx` defaults the sign-up role picker to `teacher`, and `handle_new_user()` copies sign-up metadata `role` straight into `profiles.role`. Anyone can create a teacher account. The old plan flagged this as "a later phase should let an admin assign teacher roles" — that later phase is now (§5.8). | Role hardening is a prerequisite for the teacher dashboard and for putting any real student data in the app. |
| Student accounts see only their own rows | Only in the RLS sense. Nothing ever sets `profiles.student_id` — there is no linking code or UI, and `students` has no `email` column to link on. `SUPABASE_SETUP.md` step 6 admits a student "sees the empty state". | Migration 002 must add the linking mechanism (§5.8); without it, features (4) and (5) have no real student to serve. |
| Demo-mode numbers unchanged | True: 165 / 360 / Aarav 30 / 73, and `scripts/check.mjs` still pins them. | The demo-number pins are the regression tripwire for the whole transformation: any change that moves them is a bug unless the seed itself intentionally changed (it must not). |
| Bundle budget | **Failed.** 142.3 KB vs 128 KB. The old plan predicted the risk; the budget was not raised and the check was not fixed. `verify` is red. | §8. The transformation must fix this or get an explicit, recorded budget decision — it must not silently raise the number. |

Other drift from the old plan's assumptions:

- The old plan's Phase 2 said "AI insights on the Fix Plan page" via a
  Supabase Edge Function *or* a Netlify/Vercel function. The
  transformation target is **`api/nvidia.js` (Vercel Serverless Function)**,
  following the AURA pattern (AURA ships both `api/nvidia.js` and
  `netlify/functions/nvidia.js`). The live site is Vercel, so `api/` is
  the right first target. If the deploy target ever changes to Netlify,
  the same handler moves to `netlify/functions/nvidia.js`; the browser
  client (`aiClient.js`) must not care which host serves `/api/nvidia`.
- The old plan's Phases 3–5 (teacher portal, student experience with
  goals/streaks/badges, PDF reports/score predictions) are **superseded**
  by §5 of this plan, except where this plan explicitly carries an item
  forward (goals/streaks/badges and PDF reports are out of scope — §11).
- README is stale in three places and must be updated as part of §5.10:
  it still says "No backend, no database, no external API — the whole
  demo runs from the seeded log", its "Remaining" section says "no repo
  has been supplied yet" and "No deployment is set up yet", and
  `SUPABASE_SETUP.md` step 5 names the Vercel project `eliteforce`
  while the README links `eliteforce-three.vercel.app`. Confirm the real
  Vercel project name during Phase A; do not guess it in docs.

---

## 3. The two external blockers

Only Akshith can resolve these. Nothing in §5 removes the need for them,
and every feature below states honestly what it does without them.

### Blocker 1 — No Supabase project (blocks all connected-mode work)

**What Akshith must do** (already documented in `SUPABASE_SETUP.md`,
steps 1–6; this plan adds steps for migration 002 and role promotion):

1. Create a free project at https://supabase.com/dashboard (name
   `elite-force`, region Mumbai / `ap-south-1`), save the database
   password.
2. In SQL Editor, run `supabase/migrations/001_init.sql`, then
   `supabase/migrations/002_ai_and_taxonomy.sql` (§5.8) — in that order.
3. Enable Email auth; decide confirm-email on/off (his choice; the app
   handles both).
4. Copy `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` into a local
   `.env` (never committed) and into Vercel → Project Settings →
   Environment Variables (Production + Preview), then redeploy — Vite
   bakes env vars in at build time.
5. Promote the first teacher account with the documented SQL in
   `SUPABASE_SETUP.md` (§5.8): `update public.profiles set role =
   'teacher' where email = '...';` — sign-up no longer grants teacher.
6. Verify per `SUPABASE_SETUP.md` step 6, plus the new checks in §5.8
   (teacher/student linking, RLS as both roles, migration 002 tables).

**What degrades honestly without it:** everything keeps working in demo
mode on the seeded data — Dashboard, profiles, patterns, fix plan,
compare, simulation, audit trail, deterministic chatbot, and mistake
logging (in-memory, lost on refresh — finding A2, unchanged). The
Account panel says "Demo mode". No error is shown for the absence of a
project; demo mode is the designed fallback, not a failure. What does
**not** work without it: persistence, multi-user data, teacher/student
roles, AI interaction history, custom taxonomy storage. AI features
still need Blocker 2 as well — a Supabase project alone enables no AI.

**Never needed from him:** the service-role key. It bypasses RLS and
must never appear in the app, in `.env`, in chat, or in any file. If a
later phase needs it server-side, that is a separate, explicit decision.

### Blocker 2 — No NVIDIA Nemotron API key (blocks all four AI surfaces)

**What Akshith must do:**

1. Create a key at https://build.nvidia.com/ (sign in with NVIDIA,
   open any NIM model page → **Get API Key**). It starts with `nvapi-`.
   No billing change is part of this plan.
2. Set it as the server-side secret `NVIDIA_API_KEY` in Vercel →
   Project Settings → Environment Variables (Production + Preview),
   then redeploy. For local development it lives in `.env.local` (never
   committed) and is read by `api/nvidia.js` from `process.env` — it is
   **never** a `VITE_*` variable, because `VITE_*` vars are baked into
   the browser bundle.
3. No key is needed for local unit tests: they run against fixtures and
   a stubbed `fetch` (§9).

**What degrades honestly without it:** every AI surface renders a
clear disabled state — "AI insight needs a NVIDIA key — your teacher or
admin sets it up in the deployment" — with no dead button and no fake
answer. Two surfaces have a deterministic fallback that is **labelled
as such, never as AI output** (§5.9): the mistake analyzer falls back
to the engine's own classification reasons, and the study planner falls
back to the engine's fix-plan steps. The question solver and the tutor
have no deterministic equivalent, so they show the unavailable state
only. The deterministic chatbot is unaffected — it never needed a key.
No AI call is ever attempted without a key, and no error toast is shown
for a missing key; the UI explains the state instead.

**Cost/latency note:** model is `nvidia/nemotron-3.5-lightning-30b-a3b` via NVIDIA NIM (switched from Google Gemini on 2026-12-11 — Gemini's free tier capped at 20 requests and gemini-2.0-flash was retired).
Prompts are capped (profile aggregates + at most 10 recent mistakes;
solver/tutor inputs capped by length in `aiClient.js`). The function
rate-limits per user (20 calls/hour, best-effort in-memory counter in
the function + the `ai_interactions` row as the audit record). If the
free tier is exhausted or the model errors, the UI shows the error state
with a retry — it never silently substitutes a different answer.

---

## 4. Design rules that apply to every feature in §5

These are non-negotiable; a feature that breaks one is not done.

1. **Engine first, AI second.** Classification, profiles, KPIs, fix
   plans, comparisons, simulations, and audit entries are computed by
   the deterministic engine from the mistake log. The model may explain,
   narrate, or sequence them. It may never compute, correct, or
   overwrite a number, a classification, or an audit entry.
2. **Prompt-as-data.** The browser sends `{ task, inputs }` JSON to
   `/api/nvidia` and never sends a prompt string. The server composes
   the prompt from versioned builders in `src/services/aiPrompts.js`
   (shared by the function and the tests). User text (`detail`,
   question text, tutor messages) travels as a **data field** inside
   `inputs`, is wrapped in explicit delimiters in the prompt, and is
   never an instruction. See §6.
3. **Label everything AI.** Every AI-generated string is rendered in a
   visually distinct "AI insight" treatment with the model name and the
   prompt version, and with the sentence "Check this against your
   numbers — the AI can be wrong." Engine numbers next to it carry no AI
   label, because they are not AI.
4. **Demo mode keeps working.** Every new page, component, and service
   must render and behave correctly with no Supabase config and no
   NVIDIA key. AI surfaces show their disabled state; CRUD works
   in-memory exactly like today's `addMistake`.
5. **No new heavy dependency without a lazy-load plan.** §8. The AI
   work needs no new runtime dependency at all (plain `fetch`, no
   NVIDIA Nemotron SDK in the browser or the function).
6. **RLS on every new table, no client-side security.** If a rule is
   only enforced in React, it does not exist. Every new table gets RLS
   + policies in migration 002, tested as both roles (§9).
7. **Audit log is append-only.** Edits and deletes are new audit
   entries (`MISTAKE_EDITED`, `MISTAKE_DELETED`), never rewrites of
   history. The hash chain still verifies after any CRUD operation.
8. **Delete needs a confirm, and a mistake's `code` never changes.**
   Demo codes stay sequential (`M-166`, …); connected codes stay
   UUID-derived. The app test pinning `M-166` keeps passing.

---

## 5. Feature-by-feature scope

### 5.1 (1) Real user input — edit/delete mistakes + custom subjects/topics

**Scope.** The form stops being add-only. A teacher (or the owning
student, where the role rules allow) can edit any field of a logged
mistake and delete a mistake, from the Dashboard log. Subjects and
topics stop being a hardcoded list: a teacher can add a custom subject
and custom topics under any subject, and those become available in the
form for their class. This is the foundation feature — it unblocks real
data for every AI surface, and it fixes the §2 connected-mode logging
break as a side effect.

**Files to touch / create.**

- `src/services/store.js` — add `updateMistake(mistake, user)`,
  `deleteMistake(mistakeId, user)`, `loadTaxonomy()`,
  `saveTaxonomyEntry(subject, topic, user)`; extend `loadRecords()` to
  also load taxonomy. `validateMistakeInput` gains a taxonomy
  parameter (merged seeded + custom set) and stops importing the
  hardcoded `TOPICS` as the authority.
- `src/context/AppContext.jsx` — expose `students`, `tests` (already),
  plus `subjects`, `topics` (merged taxonomy), `updateMistake`,
  `deleteMistake`, `addTaxonomyEntry`. `addMistake` keeps its
  demo/connected split; edit/delete follow the same pattern (classify
  first, persist, then append locally; failed save appends nothing).
  Audit entries: `MISTAKE_EDITED` (old → new type/marks), 
...[truncated 17430 chars]
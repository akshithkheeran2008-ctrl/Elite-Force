# Elite Force — Learning from Failure: Mistake Analytics

**Try it live:** [eliteforce-three.vercel.app/#/dashboard](https://eliteforce-three.vercel.app/#/dashboard)

A mistake-analytics demo for students: classify every lost mark, find the
repeating error, and fix the top one first. Built for the problem statement
**"Learning from failure"** (mistake analytics).

> **Simulated demo data only.** 8 invented students, 6 subjects, 5 tests,
> 165 logged mistakes — generated deterministically from a seed, so every
> number in the app recomputes from the same log. No real students, no real
> marks, no backend, no accounts.

## The problem, mapped to the product

| What the problem asks for                                              | Where it lives in Elite Force                                                                             |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Log mistakes with dates, marks lost, question/topic, time taken        | Dashboard mistake log + **Log a mistake** form (client state)                                             |
| Classify mistakes (conceptual / careless / time-pressure / misreading) | Rule-based `classifyMistake` in `src/services/classify.js`, with plain-language reasons for every verdict |
| Per-student error profile                                              | **Error Profile** page: by type, by subject, by topic, repeat topics, per-test trend                      |
| Patterns and trends across the class                                   | **Patterns & Trends** page: flagged patterns, error-type mix, costliest topics, trend by test             |
| A fix plan, not just a diagnosis                                       | **Fix Plan** page: top topics in order, each with a drill, sessions/week, and 70% recovery estimate       |
| Compare a student with the class                                       | **Compare** page: rank, gap vs class average, per-type and per-subject bars                               |
| What-if: what happens if I fix my top error?                           | **Simulation** page: pick an error type and a fix rate (50/70/90%), see the projected score               |
| Explainable, tamper-evident record                                     | **Audit Trail** page: SHA-256 hash-chained log in the AURA format, with verify + tamper demo              |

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

## Project layout

```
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
    index.js           analyseAll — one classified log drives every view
  context/AppContext.jsx   client state: mistakes + audit log + add-mistake
  components/          shared panels/stat cards/bars + AddMistakeForm + Chatbot
  pages/               Dashboard, ErrorProfile, Patterns, FixPlan, Compare,
                       Simulation, AuditTrail (hash routing, #/dashboard …)
scripts/check.mjs      headless verification incl. the worked example above
scripts/check-bundle-budget.mjs   gzip budget: 128 KB total, 85 KB max chunk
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
data font), same family as AURA / MediStock. No backend, no database, no
external API — the whole demo runs from the seeded log in the browser.

## Remaining

- **Repository push:** no repo has been supplied yet. When one is, push this
  folder as its own repository (do not merge it into AURA or MediStock).
- No deployment is set up yet (no Netlify/Vercel target chosen).

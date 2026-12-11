# Elite Force dataset

Simulated demo data for **Elite Force — Learning from failure** (mistake analytics for Class 10). Every number in the app recomputes from this data.

> **Simulated data only.** No real students, no real marks. The data is invented and deterministic: the same generator always produces the same 165 mistakes.

## Files

| File                       | Contents                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| `elite-force-dataset.json` | Students, subjects, tests, topics, error types, and all 165 mistakes with their classified error type. |
| `elite-force-dataset.csv`  | One row per mistake — the same 165 records, flat, for spreadsheets and analysis.                       |

Both files are **generated, never hand-typed**:

```bash
node scripts/export-dataset.mjs
```

The generator reads `src/data/index.js` (the seeded data the app itself uses) and `src/services/classify.js` (the engine that classifies each mistake), so the files always match what the app shows. Re-run it after any change to the seed data.

## What is in the data

- **8 students** (Class 10-A and 10-B), **6 subjects**, **5 tests** of 240 marks each.
- **165 mistakes, 360 marks lost** in total.
- Two patterns are baked in on purpose, so the analytics has something real to find:
  - **Aarav Sharma (S01)** repeats conceptual errors in Algebra — 30 mistakes, 73 marks lost.
  - **Diya Patel (S02)** makes careless sign errors under time pressure — time-pressure is her top type.
- The costliest topic is **Algebra (57 marks lost)**; the top error type overall is **conceptual (154 marks lost)**.

## Columns (CSV / `mistakes` in JSON)

| Column                                     | Meaning                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| `id`                                       | Mistake code, `M-001` … `M-165`.                                                |
| `studentId`, `studentName`                 | Who made the mistake.                                                           |
| `subject`, `topic`                         | Where it happened.                                                              |
| `testId`, `testName`, `date`               | Which test, and when.                                                           |
| `question`                                 | Question number, e.g. `Q5`.                                                     |
| `marksLost`                                | Marks lost on that mistake (1–10).                                              |
| `timeTakenSec`, `timeAllocatedSec`         | Time spent vs allocated (180 s).                                                |
| `rushed`, `misread`, `knewConcept`, `slip` | The flags the teacher logged.                                                   |
| `detail`                                   | The teacher's note, if any.                                                     |
| `errorType`                                | Engine classification: `conceptual`, `careless`, `time-pressure`, `misreading`. |
| `confidence`                               | `high`, or `medium` when no flag points clearly at a type.                      |

## How the classification works

`errorType` comes from the same `classifyMistake` function the app runs: misreading first, then a concept gap, then time pressure (flagged rushed, or finished in under 35% of the allocated time), then a slip. It is a rule-based verdict on the logged flags — not a guess, and not an AI answer.

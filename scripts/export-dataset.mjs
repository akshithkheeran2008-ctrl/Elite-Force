/**
 * Export the Elite Force demo dataset to dataset/.
 *
 * Generated from the app's own seeded data (src/data/index.js) and the
 * engine's classifier (src/services/classify.js) — never hand-typed,
 * so the files always match what the app shows. Run:
 *
 *   node scripts/export-dataset.mjs
 *
 * Outputs:
 * - dataset/elite-force-dataset.json — students, subjects, tests,
 *   topics, error types and every mistake with its classified type.
 * - dataset/elite-force-dataset.csv — one row per mistake.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ERROR_TYPES,
  MISTAKES,
  SIM_DATE,
  STUDENTS,
  SUBJECTS,
  TESTS,
  TOPICS
} from '../src/data/index.js';
import { classifyMistake } from '../src/services/classify.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'dataset');

const mistakes = MISTAKES.map((m) => {
  const verdict = classifyMistake(m);
  return {
    id: m.id,
    studentId: m.studentId,
    studentName: STUDENTS.find((s) => s.id === m.studentId)?.name ?? m.studentId,
    subject: m.subject,
    topic: m.topic,
    testId: m.testId,
    testName: TESTS.find((t) => t.id === m.testId)?.name ?? m.testId,
    date: m.date,
    question: m.question,
    marksLost: m.marksLost,
    timeTakenSec: m.timeTakenSec,
    timeAllocatedSec: m.timeAllocatedSec,
    rushed: m.rushed,
    misread: m.misread,
    knewConcept: m.knewConcept,
    slip: m.slip,
    detail: m.detail,
    errorType: verdict.type,
    confidence: verdict.confidence
  };
});

const totalMarksLost = mistakes.reduce((sum, m) => sum + m.marksLost, 0);

const dataset = {
  meta: {
    name: 'Elite Force — Learning from failure (demo dataset)',
    generated_from: 'src/data/index.js (seeded, deterministic) + src/services/classify.js',
    generated_at: new Date().toISOString().slice(0, 10),
    sim_date: SIM_DATE,
    simulated_data_only: true,
    counts: {
      students: STUDENTS.length,
      subjects: SUBJECTS.length,
      tests: TESTS.length,
      mistakes: mistakes.length,
      totalMarksLost
    }
  },
  students: STUDENTS,
  subjects: SUBJECTS,
  tests: TESTS,
  topics: TOPICS,
  errorTypes: ERROR_TYPES,
  mistakes
};

const CSV_COLUMNS = [
  'id',
  'studentId',
  'studentName',
  'subject',
  'topic',
  'testId',
  'testName',
  'date',
  'question',
  'marksLost',
  'timeTakenSec',
  'timeAllocatedSec',
  'rushed',
  'misread',
  'knewConcept',
  'slip',
  'detail',
  'errorType',
  'confidence'
];

function csvEscape(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const csv = [
  CSV_COLUMNS.join(','),
  ...mistakes.map((m) => CSV_COLUMNS.map((c) => csvEscape(m[c])).join(','))
].join('\n');

writeFileSync(join(outDir, 'elite-force-dataset.json'), `${JSON.stringify(dataset, null, 2)}\n`);
writeFileSync(join(outDir, 'elite-force-dataset.csv'), `${csv}\n`);

console.log(
  `dataset: ${mistakes.length} mistakes, ${totalMarksLost} marks lost, ` +
    `${STUDENTS.length} students, ${TESTS.length} tests`
);

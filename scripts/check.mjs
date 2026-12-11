// Elite Force headless verification — no browser needed.
// Imports the engine + data directly (pure ESM, no JSX).
// Exits non-zero if any check fails.
import { MISTAKES, STUDENTS, SUBJECTS, TESTS } from '../src/data/index.js';
import {
  analyseAll,
  sha256,
  verifyChain,
  errorProfile,
  fixPlan,
  compareStudent,
  simulateFix,
  filterMistakes,
  classifyMistake
} from '../src/services/index.js';

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures += 1;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const analysis = analyseAll(MISTAKES);
const { mistakes, profiles, kpis, auditLog } = analysis;

// --- (0) SHA-256 self-test against the standard vector ---
check(
  "sha256('abc') matches the FIPS 180-4 test vector",
  sha256('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
);

// --- (a) Dataset shape: 8 students, 6 subjects, 5 tests, 120-180 mistakes ---
check('8 students', STUDENTS.length === 8, `${STUDENTS.length} students`);
check('6 subjects', SUBJECTS.length === 6, `${SUBJECTS.length} subjects`);
check('5 tests', TESTS.length === 5, `${TESTS.length} tests`);
check(
  'Mistake count is within 120-180',
  mistakes.length >= 120 && mistakes.length <= 180,
  `${mistakes.length} mistakes`
);
check(
  'Every mistake is classified into one of the 4 types',
  mistakes.every((m) => ['conceptual', 'careless', 'time-pressure', 'misreading'].includes(m.type))
);
check(
  'Every mistake has a valid student, subject and test',
  mistakes.every(
    (m) =>
      STUDENTS.some((s) => s.id === m.studentId) &&
      SUBJECTS.includes(m.subject) &&
      TESTS.some((t) => t.id === m.testId)
  )
);

// --- (b) Worked example — Aarav Sharma (S01): the conceptual Algebra repeater ---
const aarav = errorProfile(mistakes, 'S01');
check('Aarav: 30 mistakes', aarav.totalMistakes === 30, `${aarav.totalMistakes} mistakes`);
check('Aarav: 73 marks lost', aarav.totalMarksLost === 73, `${aarav.totalMarksLost} marks`);
check('Aarav top error is conceptual', aarav.topType === 'conceptual', `top=${aarav.topType}`);
check(
  'Aarav conceptual: 15 mistakes, 50.0% of his mistakes',
  aarav.byType.conceptual.count === 15 && aarav.byType.conceptual.sharePct === 50,
  `${aarav.byType.conceptual.count} mistakes, ${aarav.byType.conceptual.sharePct}%`
);
check(
  'Aarav conceptual: 44 marks lost',
  aarav.byType.conceptual.marksLost === 44,
  `${aarav.byType.conceptual.marksLost} marks`
);
check(
  'Aarav top topic is Algebra: 11 mistakes, 33 marks lost',
  aarav.byTopic[0].topic === 'Algebra' &&
    aarav.byTopic[0].count === 11 &&
    aarav.byTopic[0].marksLost === 33,
  `${aarav.byTopic[0].topic}: ${aarav.byTopic[0].count} mistakes, ${aarav.byTopic[0].marksLost} marks`
);
const aaravPlan = fixPlan(aarav, mistakes);
check(
  'Aarav fix plan step 1 is Algebra, recovering 23.1 of 33 marks at 70%',
  aaravPlan.steps[0].focus === 'Algebra (Mathematics)' &&
    aaravPlan.steps[0].estimatedRecovery === 23.1,
  `${aaravPlan.steps[0].focus}: recover ${aaravPlan.steps[0].estimatedRecovery}`
);
const aaravSim = simulateFix(mistakes, 'S01', 'conceptual');
check(
  'Aarav simulation: fixing conceptual at 70% recovers 30.8 marks (73 -> 42.2 lost)',
  aaravSim.recoverable === 30.8 && aaravSim.projectedMarksLost === 42.2,
  `recover ${aaravSim.recoverable}, projected lost ${aaravSim.projectedMarksLost}`
);
check(
  'Aarav simulation: score rises 1127 -> 1157.8 of 1200',
  aaravSim.currentScore === 1127 && aaravSim.projectedScore === 1157.8,
  `${aaravSim.currentScore} -> ${aaravSim.projectedScore}`
);

// --- (c) Second pattern — Diya Patel (S02): rushed sign slips ---
const diya = errorProfile(mistakes, 'S02');
check('Diya top error is time-pressure', diya.topType === 'time-pressure', `top=${diya.topType}`);
check(
  'Diya time-pressure: 19 mistakes, 63.3% of her mistakes, 36 marks lost',
  diya.byType['time-pressure'].count === 19 &&
    diya.byType['time-pressure'].sharePct === 63.3 &&
    diya.byType['time-pressure'].marksLost === 36,
  `${diya.byType['time-pressure'].count} mistakes, ${diya.byType['time-pressure'].sharePct}%, ${diya.byType['time-pressure'].marksLost} marks`
);
check(
  'Diya top topic is Algebra: 10 mistakes, 20 marks lost',
  diya.byTopic[0].topic === 'Algebra' &&
    diya.byTopic[0].count === 10 &&
    diya.byTopic[0].marksLost === 20,
  `${diya.byTopic[0].topic}: ${diya.byTopic[0].count} mistakes, ${diya.byTopic[0].marksLost} marks`
);

// --- (d) Class totals recompute from the log ---
check('Class total is 165 mistakes', kpis.totalMistakes === 165, `${kpis.totalMistakes}`);
check('Class total is 360 marks lost', kpis.totalMarksLost === 360, `${kpis.totalMarksLost}`);
check(
  'Class top error type is conceptual (154 marks)',
  kpis.topErrorType === 'conceptual' && kpis.topErrorTypeMarksLost === 154,
  `${kpis.topErrorType}: ${kpis.topErrorTypeMarksLost} marks`
);
check(
  'Class top topic is Algebra (57 marks)',
  kpis.topTopic === 'Algebra' && kpis.topTopicMarksLost === 57,
  `${kpis.topTopic}: ${kpis.topTopicMarksLost} marks`
);
const recomputedTotal = profiles.reduce((s, p) => s + p.totalMarksLost, 0);
check(
  'Profiles sum to the class total',
  recomputedTotal === kpis.totalMarksLost,
  `${recomputedTotal} marks across ${profiles.length} profiles`
);
const recomputedCount = profiles.reduce((s, p) => s + p.totalMistakes, 0);
check('Profiles sum to the class mistake count', recomputedCount === kpis.totalMistakes);

// --- (e) Classifier rules, each in isolation ---
check(
  'Misread beats everything else',
  classifyMistake({
    misread: true,
    knewConcept: false,
    rushed: true,
    slip: true,
    timeTakenSec: 30,
    timeAllocatedSec: 180,
    detail: ''
  }).type === 'misreading'
);
check(
  'Unknown concept -> conceptual',
  classifyMistake({
    misread: false,
    knewConcept: false,
    rushed: false,
    slip: false,
    timeTakenSec: 150,
    timeAllocatedSec: 180,
    detail: ''
  }).type === 'conceptual'
);
check(
  'Rushed flag -> time-pressure',
  classifyMistake({
    misread: false,
    knewConcept: true,
    rushed: true,
    slip: true,
    timeTakenSec: 40,
    timeAllocatedSec: 180,
    detail: ''
  }).type === 'time-pressure'
);
check(
  'Fast finish (<=35% of time) -> time-pressure even without the flag',
  classifyMistake({
    misread: false,
    knewConcept: true,
    rushed: false,
    slip: true,
    timeTakenSec: 60,
    timeAllocatedSec: 180,
    detail: ''
  }).type === 'time-pressure'
);
check(
  'Known concept, no rush, slip -> careless',
  classifyMistake({
    misread: false,
    knewConcept: true,
    rushed: false,
    slip: true,
    timeTakenSec: 120,
    timeAllocatedSec: 180,
    detail: ''
  }).type === 'careless'
);

// --- (f) Filters, compare, simulation consistency ---
check(
  'Filter by student+subject+test+type narrows the log',
  filterMistakes(mistakes, {
    studentId: 'S01',
    subject: 'Mathematics',
    testId: 'T1',
    type: 'conceptual'
  }).every(
    (m) =>
      m.studentId === 'S01' &&
      m.subject === 'Mathematics' &&
      m.testId === 'T1' &&
      m.type === 'conceptual'
  )
);
const cmp = compareStudent(mistakes, 'S01');
check(
  'Compare: Aarav ranks by marks lost among 8 students',
  cmp.rank >= 1 && cmp.rank <= 8 && cmp.totalStudents === 8,
  `rank ${cmp.rank}/8, ${cmp.totalMarksLost} marks lost vs class avg ${cmp.classAvgMarksLost}`
);
check(
  'Compare: class average marks lost is 45',
  cmp.classAvgMarksLost === 45,
  `avg ${cmp.classAvgMarksLost}`
);
for (const t of ['conceptual', 'careless', 'time-pressure', 'misreading']) {
  const sim = simulateFix(mistakes, 'S01', t);
  check(
    `Simulation (${t}): projected = current - recoverable`,
    Math.abs(sim.projectedMarksLost - (sim.currentMarksLost - sim.recoverable)) < 0.01,
    `lost ${sim.currentMarksLost} -> ${sim.projectedMarksLost}`
  );
}

// --- (g) Audit hash chain verifies intact, tampering is detected ---
const chain = verifyChain(auditLog);
check('Audit hash chain verifies intact', chain.intact, `${auditLog.length} entries`);
const tampered = auditLog.map((e) => ({ ...e }));
tampered[2] = { ...tampered[2], action: 'Tampered action' };
check('Tampered chain is detected as broken', !verifyChain(tampered).intact, 'mutated entry #3');

// --- (h) Engine is deterministic ---
const again = analyseAll(MISTAKES);
check(
  'Engine is deterministic (analyseAll twice gives identical results)',
  JSON.stringify(again.mistakes.map((m) => m.type)) ===
    JSON.stringify(mistakes.map((m) => m.type)) &&
    JSON.stringify(again.auditLog.map((e) => e.hash)) ===
      JSON.stringify(auditLog.map((e) => e.hash))
);

console.log(
  `\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`} — ${mistakes.length} mistakes, ${kpis.totalMarksLost} marks lost, ${auditLog.length} audit entries`
);
process.exit(failures === 0 ? 0 : 1);

/**
 * @file Simulated demo data for Elite Force — "Learning from failure".
 *
 * Everything here is invented, deterministic demo data: 8 students, 6
 * subjects, 5 tests each. No real students, no real marks. The generator is
 * seeded (mulberry32), so the same code always produces the same 120-180
 * logged mistakes, and every number in the app recomputes from this file.
 *
 * Two coherent patterns are baked in on purpose, so the analytics has
 * something real to find:
 * - Aarav Sharma (S01) repeats CONCEPTUAL errors in Algebra — he does not
 *   know the concept yet, so the same topic costs him marks in every test.
 * - Diya Patel (S02) makes CARELESS sign errors UNDER TIME PRESSURE — she
 *   knows the concept, but rushes and drops minus signs.
 */

export const SIM_DATE = '2026-11-30';

/** @type {{ id: string, name: string, grade: string }[]} */
export const STUDENTS = [
  { id: 'S01', name: 'Aarav Sharma', grade: 'Class 10-A' },
  { id: 'S02', name: 'Diya Patel', grade: 'Class 10-A' },
  { id: 'S03', name: 'Kabir Singh', grade: 'Class 10-A' },
  { id: 'S04', name: 'Ananya Iyer', grade: 'Class 10-B' },
  { id: 'S05', name: 'Rohan Mehta', grade: 'Class 10-B' },
  { id: 'S06', name: 'Meera Nair', grade: 'Class 10-B' },
  { id: 'S07', name: 'Arjun Reddy', grade: 'Class 10-A' },
  { id: 'S08', name: 'Sara Khan', grade: 'Class 10-B' }
];

export const SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science'
];

/** @type {{ id: string, name: string, date: string, totalMarks: number }[]} */
export const TESTS = [
  { id: 'T1', name: 'Unit Test 1', date: '2026-09-07', totalMarks: 240 },
  { id: 'T2', name: 'Unit Test 2', date: '2026-09-28', totalMarks: 240 },
  { id: 'T3', name: 'Mid-Term', date: '2026-10-19', totalMarks: 240 },
  { id: 'T4', name: 'Unit Test 3', date: '2026-11-09', totalMarks: 240 },
  { id: 'T5', name: 'Pre-Board', date: '2026-11-30', totalMarks: 240 }
];

/** @type {Record<string, string[]>} */
export const TOPICS = {
  Mathematics: ['Algebra', 'Geometry', 'Trigonometry', 'Statistics', 'Arithmetic'],
  Physics: ['Motion', 'Electricity', 'Light', 'Heat', 'Force'],
  Chemistry: [
    'Acids & Bases',
    'Mole Concept',
    'Periodic Table',
    'Chemical Reactions',
    'Carbon Compounds'
  ],
  Biology: ['Life Processes', 'Heredity', 'Human Physiology', 'Plant Biology', 'Ecology'],
  English: ['Grammar', 'Reading Comprehension', 'Writing', 'Literature', 'Vocabulary'],
  'Computer Science': ['Python Basics', 'Data Types', 'Loops', 'Conditionals', 'File Handling']
};

export const ERROR_TYPES = ['conceptual', 'careless', 'time-pressure', 'misreading'];

/** @type {Record<string, string>} */
export const ERROR_TYPE_LABELS = {
  conceptual: 'Conceptual',
  careless: 'Careless',
  'time-pressure': 'Time Pressure',
  misreading: 'Misreading'
};

/**
 * Deterministic PRNG (mulberry32). Same seed -> same stream -> same data.
 * @param {number} seed
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALGEBRA_CONCEPTUAL_DETAILS = [
  'Treated (a+b)^2 as a^2 + b^2',
  'Solved x^2 = 16 as x = 4 only, missing x = -4',
  'Cancelled terms across a sum instead of a product',
  'Used a linear method on a quadratic equation',
  'Confused factorisation with expansion'
];

const SIGN_SLIP_DETAILS = [
  'Dropped a minus sign when transposing',
  'Sign flipped in the second step of the working',
  'Added instead of subtracting a negative term',
  'Lost the negative sign in the final answer',
  'Wrote -3 + 5 as -8'
];

const MISREAD_DETAILS = [
  'Answered for the wrong quantity asked in the question',
  'Missed the word "not" in the question stem',
  'Used cm instead of m — missed the unit in the question',
  'Answered part (a) when the question asked for part (b)'
];

const CONCEPTUAL_DETAILS = [
  'Used the wrong formula for this topic',
  'Applied the rule to the wrong case',
  'Mixed up two similar-looking concepts',
  'Started from a wrong first principle'
];

const CARELESS_DETAILS = [
  'Copied the number wrong from the previous line',
  'Arithmetic slip in the last step',
  'Wrote the right answer, then changed it to a wrong one',
  'Missed a zero when copying the answer'
];

const RUSHED_DETAILS = [
  'Skipped the checking step to save time',
  'Rushed the final step and miscalculated',
  'Left the working half-finished as time ran out'
];

/**
 * @typedef {Object} Mistake
 * @property {string} id
 * @property {string} studentId
 * @property {string} subject
 * @property {string} testId
 * @property {string} date
 * @property {string} topic
 * @property {string} question
 * @property {number} marksLost
 * @property {number} timeTakenSec
 * @property {number} timeAllocatedSec
 * @property {boolean} rushed
 * @property {boolean} misread
 * @property {boolean} knewConcept
 * @property {boolean} slip
 * @property {string} detail
 * @property {string} type
 */

/**
 * Build the full mistake log. Deterministic: no Date.now, no Math.random.
 * @returns {Mistake[]}
 */
export function buildMistakes() {
  const rng = mulberry32(20261211);
  /** @type {Mistake[]} */
  const out = [];
  let n = 0;
  const pick = (/** @type {string[]} */ arr) => arr[Math.floor(rng() * arr.length)] ?? '';
  const int = (/** @type {number} */ lo, /** @type {number} */ hi) =>
    lo + Math.floor(rng() * (hi - lo + 1));

  /**
   * @param {Object} m
   * @param {string} m.studentId
   * @param {string} m.subject
   * @param {string} m.testId
   * @param {string} m.topic
   * @param {number} m.marksLost
   * @param {number} m.timeTakenSec
   * @param {boolean} m.rushed
   * @param {boolean} m.misread
   * @param {boolean} m.knewConcept
   * @param {boolean} m.slip
   * @param {string} m.detail
   */
  function push(m) {
    n += 1;
    const test = TESTS.find((t) => t.id === m.testId);
    out.push({
      id: `M-${String(n).padStart(3, '0')}`,
      studentId: m.studentId,
      subject: m.subject,
      testId: m.testId,
      date: test ? test.date : SIM_DATE,
      topic: m.topic,
      question: `Q${int(1, 18)}`,
      marksLost: m.marksLost,
      timeTakenSec: m.timeTakenSec,
      timeAllocatedSec: 180,
      rushed: m.rushed,
      misread: m.misread,
      knewConcept: m.knewConcept,
      slip: m.slip,
      detail: m.detail,
      type: ''
    });
  }

  for (const student of STUDENTS) {
    for (const test of TESTS) {
      // Base load: 3-4 ordinary mistakes per student per test.
      const count = 3 + Math.floor(rng() * 2);
      for (let i = 0; i < count; i += 1) {
        const subject = pick(SUBJECTS);
        const topic = pick(TOPICS[subject] ?? []);
        const roll = rng();
        if (roll < 0.12) {
          push({
            studentId: student.id,
            subject,
            testId: test.id,
            topic,
            marksLost: int(1, 3),
            timeTakenSec: int(90, 170),
            rushed: false,
            misread: true,
            knewConcept: true,
            slip: false,
            detail: pick(MISREAD_DETAILS)
          });
        } else if (roll < 0.37) {
          push({
            studentId: student.id,
            subject,
            testId: test.id,
            topic,
            marksLost: int(2, 4),
            timeTakenSec: int(120, 180),
            rushed: false,
            misread: false,
            knewConcept: false,
            slip: false,
            detail: pick(CONCEPTUAL_DETAILS)
          });
        } else if (roll < 0.62) {
          push({
            studentId: student.id,
            subject,
            testId: test.id,
            topic,
            marksLost: int(1, 3),
            timeTakenSec: int(25, 65),
            rushed: true,
            misread: false,
            knewConcept: true,
            slip: true,
            detail: pick(RUSHED_DETAILS)
          });
        } else {
          push({
            studentId: student.id,
            subject,
            testId: test.id,
            topic,
            marksLost: int(1, 2),
            timeTakenSec: int(80, 170),
            rushed: false,
            misread: false,
            knewConcept: true,
            slip: true,
            detail: pick(CARELESS_DETAILS)
          });
        }
      }

      // Pattern 1 — Aarav Sharma: 2 extra conceptual Algebra errors per test.
      if (student.id === 'S01') {
        for (let i = 0; i < 2; i += 1) {
          push({
            studentId: 'S01',
            subject: 'Mathematics',
            testId: test.id,
            topic: 'Algebra',
            marksLost: 3,
            timeTakenSec: int(140, 175),
            rushed: false,
            misread: false,
            knewConcept: false,
            slip: false,
            detail: ALGEBRA_CONCEPTUAL_DETAILS[(n + i) % ALGEBRA_CONCEPTUAL_DETAILS.length] ?? ''
          });
        }
      }
      // Pattern 2 — Diya Patel: 2 extra rushed sign slips in Algebra per test.
      if (student.id === 'S02') {
        for (let i = 0; i < 2; i += 1) {
          push({
            studentId: 'S02',
            subject: 'Mathematics',
            testId: test.id,
            topic: 'Algebra',
            marksLost: 2,
            timeTakenSec: int(30, 55),
            rushed: true,
            misread: false,
            knewConcept: true,
            slip: true,
            detail: SIGN_SLIP_DETAILS[(n + i) % SIGN_SLIP_DETAILS.length] ?? ''
          });
        }
      }
    }
  }
  return out;
}

/** The seeded mistake log. Classification is filled in by the engine. */
export const MISTAKES = buildMistakes();

/** @param {string} id */
export function studentName(id) {
  const s = STUDENTS.find((x) => x.id === id);
  return s ? s.name : id;
}

/** @param {string} id */
export function testName(id) {
  const t = TESTS.find((x) => x.id === id);
  return t ? t.name : id;
}

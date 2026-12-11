/**
 * @file Teacher dashboard services (Phase 3).
 *
 * Pure, unit-testable functions behind the teacher pages. Every function
 * takes its records (and the teacher id) as explicit parameters and never
 * touches Supabase itself — persistence lives in `store.js`
 * (saveStudent / saveTest / saveAssignment / deleteStudent). The engine
 * (errorProfile / fixPlan / compareStudent / simulateAllTypes /
 * analyseAll) is the single source of truth for every number here:
 * aggregates recompute from the classified log, and the teaching
 * recommendations are fixed rules over those aggregates, labelled as
 * derived from class data — never presented as AI.
 *
 * Ownership: a student row carries `createdBy` (the teacher who added
 * it) when known. In demo mode the teacher id is '' and the demo
 * teacher owns the seeded class. In connected mode RLS already scopes
 * `loadRecords` to the teacher's own rows; the `createdBy` checks here
 * are defence in depth for callers that pass unscoped rows.
 */
import { ERROR_TYPE_LABELS, ERROR_TYPES } from '../data/index.js';
import { sanitizeText } from './auth.js';
import { classifyAll } from './classify.js';
import { compareStudent } from './compare.js';
import { fixPlan } from './fixPlan.js';
import { analyseAll } from './index.js';
import { errorProfile } from './profile.js';
import { simulateAllTypes } from './simulate.js';

/**
 * @typedef {import('./store.js').StudentRecord} StudentRecord
 * @typedef {import('./store.js').TestRecord} TestRecord
 * @typedef {import('./store.js').AssignmentRecord} AssignmentRecord
 * @typedef {import('./store.js').Records} Records
 */

/** Student / test names: 2–80 characters after cleaning. */
export const MAX_STUDENT_NAME_LENGTH = 80;
export const MAX_GRADE_LENGTH = 40;
export const MAX_TEST_NAME_LENGTH = 80;
/** Largest total-marks value a test may carry. */
export const MAX_TOTAL_MARKS = 1000;

/**
 * A local id for a record created in demo mode (or before its first
 * save). The `local-` prefix can never collide with a seeded id
 * (S01…, T1…) or a Supabase UUID.
 * @param {string} prefix
 * @returns {string}
 */
function newLocalId(prefix) {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `fallback-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000000)}`;
  return `local-${prefix}-${uuid.slice(0, 8)}`;
}

/**
 * '' is valid (means "no date"); otherwise YYYY-MM-DD and a real
 * calendar date (2026-02-30 is rejected, not rolled over to March).
 * @param {string} value
 * @returns {boolean}
 */
function isValidDate(value) {
  if (value === '') return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// ---------------------------------------------------------------------------
// Students
// ---------------------------------------------------------------------------

/**
 * Validate a new student's name and grade against the existing roster.
 * Throws a clear Error on the first problem; returns the cleaned pair.
 * @param {unknown} name
 * @param {unknown} grade
 * @param {StudentRecord[]} students existing roster (duplicate-name check)
 * @returns {{ name: string, grade: string }}
 */
export function validateStudentInput(name, grade, students) {
  const cleanName = sanitizeText(name, 1000);
  if (cleanName.length < 2) {
    throw new Error('Student name must be at least 2 characters.');
  }
  if (cleanName.length > MAX_STUDENT_NAME_LENGTH) {
    throw new Error(`Student name must be at most ${MAX_STUDENT_NAME_LENGTH} characters.`);
  }
  if (students.some((s) => s.name.toLowerCase() === cleanName.toLowerCase())) {
    throw new Error(`"${cleanName}" is already a student.`);
  }
  const cleanGrade = sanitizeText(grade, 1000);
  if (cleanGrade.length < 1) {
    throw new Error('Grade is required (e.g. Class 10-A).');
  }
  if (cleanGrade.length > MAX_GRADE_LENGTH) {
    throw new Error(`Grade must be at most ${MAX_GRADE_LENGTH} characters.`);
  }
  return { name: cleanName, grade: cleanGrade };
}

/**
 * Build a new student record from validated input. Pure: the caller
 * appends the returned record to its roster (demo mode) or persists it
 * first with `saveStudent` (connected mode) and uses the stored row.
 * @param {StudentRecord[]} students existing roster (duplicate check)
 * @param {{ name: unknown, grade: unknown }} input
 * @param {string} teacherId '' in demo mode
 * @returns {StudentRecord}
 */
export function addStudent(students, input, teacherId) {
  const clean = validateStudentInput(input.name, input.grade, students);
  /** @type {StudentRecord} */
  const student = { id: newLocalId('student'), name: clean.name, grade: clean.grade };
  if (teacherId) student.createdBy = teacherId;
  return student;
}

/**
 * The teacher's own students: every row they created, plus rows with
 * no recorded creator (the seeded demo class). In connected mode RLS
 * already returns only the teacher's own rows, so this is a no-op
 * there — it matters for callers that pass an unscoped roster.
 * @param {StudentRecord[]} students
 * @param {string} teacherId '' in demo mode
 * @returns {StudentRecord[]}
 */
export function listOwnStudents(students, teacherId) {
  if (!teacherId) return [...students];
  return students.filter((s) => !s.createdBy || s.createdBy === teacherId);
}

/**
 * True when `studentId` is one of the teacher's own students.
 * @param {StudentRecord[]} students
 * @param {string} studentId
 * @param {string} teacherId '' in demo mode
 * @returns {boolean}
 */
export function isOwnStudent(students, studentId, teacherId) {
  const target = students.find((s) => s.id === studentId);
  if (!target) return false;
  if (teacherId && target.createdBy && target.createdBy !== teacherId) return false;
  return true;
}

/**
 * Remove a student from a roster. Throws when the id is unknown or the
 * student belongs to another teacher. Pure: returns the roster without
 * the student; the caller persists the removal with `deleteStudent`
 * in connected mode. (Deleting a student also removes their logged
 * mistakes — the database cascades, and the page's confirm step says so.)
 * @param {StudentRecord[]} students
 * @param {string} studentId
 * @param {string} teacherId '' in demo mode
 * @returns {StudentRecord[]}
 */
export function removeStudent(students, studentId, teacherId) {
  const target = students.find((s) => s.id === studentId);
  if (!target) throw new Error(`Unknown student: ${studentId}.`);
  if (teacherId && target.createdBy && target.createdBy !== teacherId) {
    throw new Error('You can only remove students you added.');
  }
  return students.filter((s) => s.id !== studentId);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

/**
 * Validate a new test: name 2–80 characters, optional date that must
 * be a real calendar date, total marks a whole number 1–1000.
 * @param {unknown} name
 * @param {unknown} date '' or YYYY-MM-DD
 * @param {unknown} totalMarks
 * @returns {{ name: string, date: string, totalMarks: number }}
 */
export function validateTestInput(name, date, totalMarks) {
  const cleanName = sanitizeText(name, 1000);
  if (cleanName.length < 2) {
    throw new Error('Test name must be at least 2 characters.');
  }
  if (cleanName.length > MAX_TEST_NAME_LENGTH) {
    throw new Error(`Test name must be at most ${MAX_TEST_NAME_LENGTH} characters.`);
  }
  const cleanDate = sanitizeText(date, 10);
  if (!isValidDate(cleanDate)) {
    throw new Error('Date must be a real calendar date (YYYY-MM-DD).');
  }
  const marks = typeof totalMarks === 'string' ? Number(totalMarks) : totalMarks;
  if (
    typeof marks !== 'number' ||
    !Number.isInteger(marks) ||
    marks < 1 ||
    marks > MAX_TOTAL_MARKS
  ) {
    throw new Error(`Total marks must be a whole number between 1 and ${MAX_TOTAL_MARKS}.`);
  }
  return { name: cleanName, date: cleanDate, totalMarks: marks };
}

/**
 * Build a new test record from validated input. Pure: the caller
 * appends it (demo mode) or persists it first with `saveTest`.
 * @param {{ name: unknown, date: unknown, totalMarks: unknown }} input
 * @returns {TestRecord}
 */
export function createTest(input) {
  const clean = validateTestInput(input.name, input.date, input.totalMarks);
  return {
    id: newLocalId('test'),
    name: clean.name,
    date: clean.date,
    totalMarks: clean.totalMarks
  };
}

// ---------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------

/**
 * Validate an assignment: the test must exist, the due date is
 * required and must be a real calendar date, and at least one known
 * student must be assigned (duplicates are removed).
 * @param {unknown} testId
 * @param {unknown} dueDate YYYY-MM-DD, required
 * @param {unknown} studentIds
 * @param {TestRecord[]} tests
 * @param {StudentRecord[]} students
 * @returns {{ testId: string, dueDate: string, studentIds: string[] }}
 */
export function validateAssignmentInput(testId, dueDate, studentIds, tests, students) {
  const cleanTestId = sanitizeText(testId, 100);
  if (!tests.some((t) => t.id === cleanTestId)) {
    throw new Error(`Unknown test: ${cleanTestId}.`);
  }
  const cleanDue = sanitizeText(dueDate, 10);
  if (cleanDue === '') throw new Error('Due date is required.');
  if (!isValidDate(cleanDue)) {
    throw new Error('Due date must be a real calendar date (YYYY-MM-DD).');
  }
  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    throw new Error('Assign the test to at least one student.');
  }
  /** @type {string[]} */
  const ids = [];
  for (const raw of studentIds) {
    const id = sanitizeText(raw, 100);
    if (!students.some((s) => s.id === id)) {
      throw new Error(`Unknown student: ${id}.`);
    }
    if (!ids.includes(id)) ids.push(id);
  }
  return { testId: cleanTestId, dueDate: cleanDue, studentIds: ids };
}

/**
 * Build a new assignment record from validated input. Pure: the caller
 * appends it (demo mode) or persists it first with `saveAssignment`.
 * @param {{ testId: unknown, dueDate: unknown, studentIds: unknown }} input
 * @param {string} teacherId '' in demo mode
 * @param {TestRecord[]} tests
 * @param {StudentRecord[]} students
 * @returns {AssignmentRecord}
 */
export function createAssignment(input, teacherId, tests, students) {
  const clean = validateAssignmentInput(
    input.testId,
    input.dueDate,
    input.studentIds,
    tests,
    students
  );
  return {
    id: newLocalId('assignment'),
    teacherId,
    testId: clean.testId,
    dueDate: clean.dueDate,
    studentIds: clean.studentIds,
    createdAt: new Date().toISOString()
  };
}

// ---------------------------------------------------------------------------
// Class analytics — real aggregates only, rule-based recommendations.
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} ClassGap
 * @property {'topic' | 'type' | 'subject'} kind what the gap is about
 * @property {string} label human-readable name (topic, error type or subject)
 * @property {number} count mistakes in the gap
 * @property {number} marksLost marks lost in the gap
 * @property {string} recommendation fixed rule text for this gap
 */

/**
 * @typedef {Object} ClassAggregates
 * @property {number} totalStudents
 * @property {number} totalMistakes
 * @property {number} totalMarksLost
 * @property {number} avgMarksLostPerStudent
 * @property {number} avgMistakesPerStudent
 * @property {{ subject: string, count: number, marksLost: number }[]} bySubject
 * @property {{ type: string, label: string, count: number, marksLost: number, sharePct: number }[]} byType
 * @property {{ topic: string, subject: string, count: number, marksLost: number }[]} byTopic
 * @property {{ testId: string, count: number, marksLost: number }[]} trend
 * @property {ClassGap[]} gaps biggest gaps first (at most 5)
 * @property {string[]} recommendations fixed rules over the aggregates,
 *   derived from class data — never presented as AI
 */

/** Fixed rule text per error type, used for the top-type gap. */
const TYPE_RECOMMENDATIONS = /** @type {Record<string, string>} */ ({
  conceptual:
    'Re-teach the concept from the basics with worked examples before any timed practice.',
  careless: 'Add a class checking habit: re-read the question and the final line before moving on.',
  'time-pressure': 'Practise under a timer in short bursts, so speed stops costing accuracy.',
  misreading: 'Train question reading: underline the asked quantity before starting.'
});

/**
 * The biggest gaps in the class log: the costliest error type, the
 * three costliest topics, and the costliest subject — each with the
 * fixed rule that addresses it. Sorted by marks lost, at most 5.
 * @param {import('./profile.js').ErrorProfile} classProfile
 * @returns {ClassGap[]}
 */
function buildGaps(classProfile) {
  /** @type {ClassGap[]} */
  const gaps = [];
  const topTypeRow = classProfile.byType[classProfile.topType] ?? {
    count: 0,
    marksLost: 0,
    sharePct: 0
  };
  if (topTypeRow.marksLost > 0) {
    const label = ERROR_TYPE_LABELS[classProfile.topType] ?? classProfile.topType;
    gaps.push({
      kind: 'type',
      label,
      count: topTypeRow.count,
      marksLost: topTypeRow.marksLost,
      recommendation:
        `${label} errors: ${topTypeRow.count} mistakes cost ${topTypeRow.marksLost} marks. ` +
        (TYPE_RECOMMENDATIONS[classProfile.topType] ?? 'Review this error type as a class.')
    });
  }
  for (const row of classProfile.byTopic.slice(0, 3)) {
    if (row.marksLost <= 0) continue;
    gaps.push({
      kind: 'topic',
      label: `${row.topic} (${row.subject})`,
      count: row.count,
      marksLost: row.marksLost,
      recommendation: `Re-teach ${row.topic} (${row.subject}) as a class: ${row.count} mistakes cost ${row.marksLost} marks.`
    });
  }
  const topSubject = classProfile.bySubject[0];
  if (topSubject && topSubject.marksLost > 0) {
    gaps.push({
      kind: 'subject',
      label: topSubject.subject,
      count: topSubject.count,
      marksLost: topSubject.marksLost,
      recommendation: `Focus the next revision block on ${topSubject.subject}: ${topSubject.marksLost} marks lost across ${topSubject.count} mistakes.`
    });
  }
  return gaps.sort((a, b) => b.marksLost - a.marksLost).slice(0, 5);
}

/**
 * Teaching recommendations: the gap rules, plus a trend line when
 * marks lost are rising across tests. Every line carries its numbers,
 * so a teacher can check it against the tables above.
 * @param {ClassGap[]} gaps
 * @param {ReturnType<typeof analyseAll>} analysis
 * @returns {string[]}
 */
function buildRecommendations(gaps, analysis) {
  /** @type {string[]} */
  const recommendations = gaps.map((g) => g.recommendation);
  const trend = analysis.trend;
  const first = trend[0];
  const last = trend[trend.length - 1];
  if (first && last && trend.length > 1 && last.marksLost > first.marksLost) {
    recommendations.push(
      `Marks lost rose from ${first.marksLost} in the first test to ${last.marksLost} in the latest — the gap is widening, not closing. Re-test the top topics before the next test.`
    );
  }
  if (analysis.kpis.totalMarksLost === 0) {
    recommendations.push(
      'No marks lost in the log yet — nothing to fix. Log mistakes to see gaps here.'
    );
  }
  return recommendations;
}

/**
 * Class performance analytics from the real log: per-subject, per-type
 * and per-topic totals, class averages, the trend across tests, the
 * common learning gaps, and rule-based teaching recommendations.
 * @param {Records} records
 * @returns {ClassAggregates}
 */
export function classAggregates(records) {
  const analysis = analyseAll(records.mistakes, records.students);
  const classProfile = analysis.classProfile;
  const byType = ERROR_TYPES.map((type) => {
    const row = classProfile.byType[type] ?? { count: 0, marksLost: 0, sharePct: 0 };
    return {
      type,
      label: ERROR_TYPE_LABELS[type] ?? type,
      count: row.count,
      marksLost: row.marksLost,
      sharePct: row.sharePct
    };
  });
  const gaps = buildGaps(classProfile);
  return {
    totalStudents: analysis.kpis.totalStudents,
    totalMistakes: analysis.kpis.totalMistakes,
    totalMarksLost: analysis.kpis.totalMarksLost,
    avgMarksLostPerStudent: analysis.kpis.avgMarksLostPerStudent,
    avgMistakesPerStudent: analysis.kpis.avgMistakesPerStudent,
    bySubject: classProfile.bySubject.map((r) => ({
      subject: r.subject,
      count: r.count,
      marksLost: r.marksLost
    })),
    byType,
    byTopic: classProfile.byTopic.map((r) => ({
      topic: r.topic,
      subject: r.subject,
      count: r.count,
      marksLost: r.marksLost
    })),
    trend: analysis.trend.map((t) => ({
      testId: t.testId,
      count: t.count,
      marksLost: t.marksLost
    })),
    gaps,
    recommendations: buildRecommendations(gaps, analysis)
  };
}

// ---------------------------------------------------------------------------
// Individual student report — teacher's own students only.
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} StudentReport
 * @property {StudentRecord} student
 * @property {ReturnType<typeof errorProfile>} profile
 * @property {ReturnType<typeof fixPlan>} plan
 * @property {ReturnType<typeof simulateAllTypes>} simulations one per error type
 * @property {ReturnType<typeof compareStudent>} compare against the class
 */

/**
 * Everything a teacher needs for one student's report, from the real
 * log. Throws when the student is unknown or belongs to another
 * teacher — the page turns that into a "not your student" message.
 * @param {Records} records
 * @param {string} studentId
 * @param {string} teacherId '' in demo mode
 * @returns {StudentReport}
 */
export function studentReportData(records, studentId, teacherId) {
  if (!isOwnStudent(records.students, studentId, teacherId)) {
    throw new Error('This student is not in your class.');
  }
  const student = records.students.find((s) => s.id === studentId);
  if (!student) throw new Error(`Unknown student: ${studentId}.`);
  // Classify first: records may hold the raw log (type unset), and the
  // engine functions below read `type`. Re-classifying an already
  // classified log is idempotent — same flags, same verdict.
  const mistakes = classifyAll(records.mistakes);
  const profile = errorProfile(mistakes, studentId);
  return {
    student,
    profile,
    plan: fixPlan(profile, mistakes),
    simulations: simulateAllTypes(mistakes, studentId),
    compare: compareStudent(mistakes, studentId, records.students)
  };
}

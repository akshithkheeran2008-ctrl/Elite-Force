/**
 * @file Data layer for Elite Force (Phase 1).
 *
 * One place that answers "where do records live?": demo mode returns the
 * seeded data and `saveMistake` is a no-op; connected mode (Supabase
 * configured AND signed in) reads/writes the Postgres tables from
 * supabase/migrations/001_init.sql.
 *
 * The engine stays the single source of truth for classification:
 * `classifyMistake` runs first, in the app, and the database stores the
 * verdict — there is no second classifier anywhere.
 */
import { MISTAKES, STUDENTS, SUBJECTS, TESTS, TOPICS } from '../data/index.js';
import { getSupabaseClient, isConfigured } from './supabase.js';
import { sanitizeText } from './auth.js';

export { isConfigured } from './supabase.js';
export { isSupabaseConfigured } from './supabase.js';

/**
 * @typedef {Object} StudentRecord
 * @property {string} id
 * @property {string} name
 * @property {string} grade
 */

/**
 * @typedef {Object} TestRecord
 * @property {string} id
 * @property {string} name
 * @property {string} date
 * @property {number} totalMarks
 */

/**
 * @typedef {Object} Records
 * @property {StudentRecord[]} students
 * @property {TestRecord[]} tests
 * @property {import('../data/index.js').Mistake[]} mistakes
 */

/**
 * @typedef {Object} AddMistakeInput
 * @property {string} studentId
 * @property {string} subject
 * @property {string} testId
 * @property {string} date
 * @property {string} topic
 * @property {string} question
 * @property {number} marksLost
 * @property {number} timeTakenSec
 * @property {boolean} rushed
 * @property {boolean} misread
 * @property {boolean} knewConcept
 * @property {boolean} slip
 * @property {string} detail
 */

/** Demo-mode records: the seeded dataset, unchanged. */
export function demoRecords() {
  return { students: STUDENTS, tests: TESTS, mistakes: MISTAKES };
}

/**
 * Map one `students` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {StudentRecord}
 */
export function mapStudentRow(row) {
  return {
    id: typeof row.id === 'string' ? row.id : '',
    name: typeof row.name === 'string' ? row.name : '',
    grade: typeof row.grade === 'string' ? row.grade : ''
  };
}

/**
 * Map one `tests` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {TestRecord}
 */
export function mapTestRow(row) {
  return {
    id: typeof row.id === 'string' ? row.id : '',
    name: typeof row.name === 'string' ? row.name : '',
    date: typeof row.date === 'string' ? row.date : '',
    totalMarks: typeof row.total_marks === 'number' ? row.total_marks : 0
  };
}

/**
 * Map one `mistakes` row from the database to the app's Mistake shape.
 * The human code (`code`) becomes the app's `id`.
 * @param {Record<string, unknown>} row
 * @returns {import('../data/index.js').Mistake}
 */
export function mapMistakeRow(row) {
  const createdAt = stringField(row, 'created_at');
  return {
    id: stringField(row, 'code'),
    studentId: stringField(row, 'student_id'),
    subject: stringField(row, 'subject'),
    testId: stringField(row, 'test_id'),
    date: createdAt.slice(0, 10),
    topic: stringField(row, 'topic'),
    question: stringField(row, 'question'),
    marksLost: numberField(row, 'marks_lost', 0),
    timeTakenSec: numberField(row, 'time_taken_sec', 0),
    timeAllocatedSec: numberField(row, 'time_allocated_sec', 180),
    rushed: row.rushed === true,
    misread: row.misread === true,
    knewConcept: row.knew_concept !== false,
    slip: row.slip === true,
    detail: stringField(row, 'detail'),
    type: stringField(row, 'type')
  };
}

/**
 * @param {Record<string, unknown>} row
 * @param {string} key
 */
function stringField(row, key) {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

/**
 * @param {Record<string, unknown>} row
 * @param {string} key
 * @param {number} fallback
 */
function numberField(row, key, fallback) {
  const value = row[key];
  return typeof value === 'number' ? value : fallback;
}

/**
 * Load every record the app needs. Demo mode returns the seeded data;
 * connected mode fetches all three tables from Supabase.
 * @returns {Promise<Records>}
 */
export async function loadRecords() {
  if (!isConfigured()) return demoRecords();
  const client = await getSupabaseClient();
  if (!client) return demoRecords();
  const [studentsRes, testsRes, mistakesRes] = await Promise.all([
    client.from('students').select('id, name, grade').order('name'),
    client.from('tests').select('id, name, date, total_marks').order('date'),
    client.from('mistakes').select('*').order('created_at')
  ]);
  const firstError = studentsRes.error ?? testsRes.error ?? mistakesRes.error;
  if (firstError) throw new Error(firstError.message);
  return {
    students: (studentsRes.data ?? []).map(mapStudentRow),
    tests: (testsRes.data ?? []).map(mapTestRow),
    mistakes: (mistakesRes.data ?? []).map(mapMistakeRow)
  };
}

/**
 * Human code for a mistake saved to Supabase. Demo mode keeps the
 * sequential M-166 scheme (the app test pins it); connected mode uses a
 * UUID-derived code so two logs can never collide (audit finding A4).
 */
export function makeConnectedCode() {
  const uuid =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `fallback-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000000)}`;
  return `M-${uuid.slice(0, 8).toUpperCase()}`;
}

/**
 * Persist one already-classified mistake. Demo mode is a no-op that
 * returns the mistake unchanged; connected mode inserts the row
 * (with the engine's verdict in `type`) and returns the stored shape.
 * @param {import('../data/index.js').Mistake} mistake
 * @param {{ id: string } | null} user
 * @returns {Promise<import('../data/index.js').Mistake>}
 */
export async function saveMistake(mistake, user) {
  if (!isConfigured()) return mistake;
  const client = await getSupabaseClient();
  if (!client) return mistake;
  const { data, error } = await client
    .from('mistakes')
    .insert({
      code: mistake.id,
      student_id: mistake.studentId,
      test_id: mistake.testId === '' ? null : mistake.testId,
      subject: mistake.subject,
      topic: mistake.topic,
      question: mistake.question,
      marks_lost: mistake.marksLost,
      time_taken_sec: mistake.timeTakenSec,
      time_allocated_sec: mistake.timeAllocatedSec,
      rushed: mistake.rushed,
      misread: mistake.misread,
      knew_concept: mistake.knewConcept,
      slip: mistake.slip,
      detail: mistake.detail,
      type: mistake.type,
      created_by: user ? user.id : null
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Supabase returned no row for the saved mistake.');
  return mapMistakeRow(/** @type {Record<string, unknown>} */ (data));
}

/**
 * Validate a mistake form before it reaches the engine or the store
 * (audit finding A3). Throws a clear Error on the first problem.
 * Returns a cleaned copy (trimmed text, control characters stripped).
 * Valid inputs pass through unchanged, so demo behaviour is identical.
 * @param {AddMistakeInput} form
 * @param {StudentRecord[]} students
 * @param {TestRecord[]} tests
 * @returns {AddMistakeInput}
 */
export function validateMistakeInput(form, students, tests) {
  if (!students.some((s) => s.id === form.studentId)) {
    throw new Error(`Unknown student: ${String(form.studentId)}.`);
  }
  if (!SUBJECTS.includes(form.subject)) {
    throw new Error(`Unknown subject: ${String(form.subject)}.`);
  }
  if (!tests.some((t) => t.id === form.testId)) {
    throw new Error(`Unknown test: ${String(form.testId)}.`);
  }
  const topics = TOPICS[form.subject] ?? [];
  if (!topics.includes(form.topic)) {
    throw new Error(`Unknown topic "${String(form.topic)}" for ${String(form.subject)}.`);
  }
  if (!Number.isFinite(form.marksLost) || form.marksLost < 1 || form.marksLost > 10) {
    throw new Error('Marks lost must be a number between 1 and 10.');
  }
  if (!Number.isFinite(form.timeTakenSec) || form.timeTakenSec < 5 || form.timeTakenSec > 180) {
    throw new Error('Time taken must be a number between 5 and 180 seconds.');
  }
  return {
    ...form,
    question: sanitizeText(form.question, 40),
    detail: sanitizeText(form.detail, 500)
  };
}

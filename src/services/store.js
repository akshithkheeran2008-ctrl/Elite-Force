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
import { getSession, sanitizeText } from './auth.js';
import {
  feedbackTeacherName,
  loadDemoFeedback,
  makeFeedbackId,
  mapFeedbackRow,
  saveDemoFeedback,
  validateFeedbackBody,
  validateFeedbackInput
} from './feedback.js';

export { isConfigured } from './supabase.js';
export { isSupabaseConfigured } from './supabase.js';

/**
 * @typedef {Object} StudentRecord
 * @property {string} id
 * @property {string} name
 * @property {string} grade
 * @property {string} [createdBy] uuid of the teacher who created this
 *   student, when known (teacher dashboard ownership checks)
 */

/**
 * @typedef {Object} TestRecord
 * @property {string} id
 * @property {string} name
 * @property {string} date
 * @property {number} totalMarks
 */

/**
 * @typedef {Object} AssignmentRecord
 * @property {string} id
 * @property {string} teacherId
 * @property {string} testId
 * @property {string} dueDate '' when unset
 * @property {string[]} studentIds
 * @property {string} createdAt
 */

/**
 * @typedef {Object} ParentLink
 * @property {string} parentId auth user id of the parent
 * @property {string} studentId app student id of the linked child
 */

/**
 * @typedef {Object} TeacherAssignmentLink
 * @property {string} teacherId auth user id of the teacher
 * @property {string} studentId app student id of the assigned student
 */

/**
 * @typedef {import('./feedback.js').Feedback} Feedback teacher feedback
 *   for one student (see feedback.js for the shape)
 */

/**
 * @typedef {Object} FeedbackInput
 * @property {string} studentId
 * @property {string} body
 */

/**
 * @typedef {Object} Records
 * @property {StudentRecord[]} students
 * @property {TestRecord[]} tests
 * @property {import('../data/index.js').Mistake[]} mistakes
 * @property {CustomTaxonomy} customTaxonomy the signed-in user's own
 *   subjects and topics; empty in demo mode and when migration 003
 *   has not been applied yet
 * @property {string[]} ownMistakeIds ids (codes) of the mistakes the
 *   signed-in user created; empty in demo mode, where ownership is
 *   tracked in memory by the app instead
 */

/**
 * @typedef {Object} CustomTaxonomy
 * @property {string[]} subjects custom subjects the user added
 * @property {Record<string, string[]>} topics custom topics per subject
 *   (keyed by subject name, seeded or custom)
 */

/**
 * @typedef {Object} CustomTopicRow
 * @property {string} id
 * @property {string} userId
 * @property {string} subject
 * @property {string} topic '' marks a subject with no topics yet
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

/** Maximum custom subjects per user. */
export const MAX_CUSTOM_SUBJECTS = 20;
/** Maximum custom topics per subject, per user. */
export const MAX_CUSTOM_TOPICS_PER_SUBJECT = 30;
/** Custom subject/topic names: 2–40 characters after cleaning. */
export const TAXONOMY_NAME_MIN_LENGTH = 2;
export const TAXONOMY_NAME_MAX_LENGTH = 40;

/** @returns {CustomTaxonomy} */
export function emptyTaxonomy() {
  return { subjects: [], topics: {} };
}

/** Demo-mode records: the seeded dataset, unchanged. */
export function demoRecords() {
  return {
    students: STUDENTS,
    tests: TESTS,
    mistakes: MISTAKES,
    customTaxonomy: emptyTaxonomy(),
    ownMistakeIds: []
  };
}

/**
 * Map one `students` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {StudentRecord}
 */
export function mapStudentRow(row) {
  /** @type {StudentRecord} */
  const student = {
    id: typeof row.id === 'string' ? row.id : '',
    name: typeof row.name === 'string' ? row.name : '',
    grade: typeof row.grade === 'string' ? row.grade : ''
  };
  if (typeof row.created_by === 'string' && row.created_by) {
    student.createdBy = row.created_by;
  }
  return student;
}

/**
 * Map one `assignments` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {AssignmentRecord}
 */
export function mapAssignmentRow(row) {
  const studentIds = Array.isArray(row.student_ids)
    ? row.student_ids.filter((id) => typeof id === 'string')
    : [];
  return {
    id: stringField(row, 'id'),
    teacherId: stringField(row, 'teacher_id'),
    testId: stringField(row, 'test_id'),
    dueDate: stringField(row, 'due_date'),
    studentIds,
    createdAt: stringField(row, 'created_at')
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
 * Map one `custom_topics` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {CustomTopicRow}
 */
export function mapCustomTopicRow(row) {
  return {
    id: stringField(row, 'id'),
    userId: stringField(row, 'user_id'),
    subject: stringField(row, 'subject'),
    topic: stringField(row, 'topic')
  };
}

/**
 * Build a CustomTaxonomy from `custom_topics` rows. A row with an empty
 * topic marks a subject that exists but has no topics yet; it contributes
 * the subject name and no topic.
 * @param {Record<string, unknown>[]} rows
 * @returns {CustomTaxonomy}
 */
export function taxonomyFromRows(rows) {
  /** @type {CustomTaxonomy} */
  const taxonomy = { subjects: [], topics: {} };
  for (const row of rows) {
    const mapped = mapCustomTopicRow(row);
    if (!mapped.subject) continue;
    if (!taxonomy.subjects.includes(mapped.subject)) {
      taxonomy.subjects.push(mapped.subject);
      taxonomy.topics[mapped.subject] = [];
    }
    if (mapped.topic) {
      const list = taxonomy.topics[mapped.subject] ?? [];
      if (!list.includes(mapped.topic)) list.push(mapped.topic);
      taxonomy.topics[mapped.subject] = list;
    }
  }
  return taxonomy;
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
 * connected mode fetches all tables from Supabase, including the user's
 * own custom taxonomy (migration 003) and which mistakes they created.
 * A failing custom_topics query is treated as an empty taxonomy rather
 * than failing the whole load — the table does not exist until
 * migration 003 has been applied to the project.
 * @returns {Promise<Records>}
 */
export async function loadRecords() {
  if (!isConfigured()) return demoRecords();
  const client = await getSupabaseClient();
  if (!client) return demoRecords();
  const [studentsRes, testsRes, mistakesRes, taxonomyRes] = await Promise.all([
    client.from('students').select('id, name, grade, created_by').order('name'),
    client.from('tests').select('id, name, date, total_marks').order('date'),
    client.from('mistakes').select('*').order('created_at'),
    client.from('custom_topics').select('id, user_id, subject, topic').order('subject')
  ]);
  const firstError = studentsRes.error ?? testsRes.error ?? mistakesRes.error;
  if (firstError) throw new Error(firstError.message);
  const customTaxonomy = taxonomyRes.error
    ? emptyTaxonomy()
    : taxonomyFromRows(/** @type {Record<string, unknown>[]} */ (taxonomyRes.data ?? []));
  const sessionUser = await getSession().catch(() => null);
  const ownMistakeIds = sessionUser
    ? /** @type {Record<string, unknown>[]} */ (mistakesRes.data ?? [])
        .filter((row) => row.created_by === sessionUser.id)
        .map((row) => stringField(row, 'code'))
    : [];
  return {
    students: (studentsRes.data ?? []).map(mapStudentRow),
    tests: (testsRes.data ?? []).map(mapTestRow),
    mistakes: (mistakesRes.data ?? []).map(mapMistakeRow),
    customTaxonomy,
    ownMistakeIds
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
 * Persist one custom subject or topic. A subject with no topics yet is
 * stored as a row with an empty topic (see 003_custom_taxonomy.sql).
 * Demo mode is a no-op that returns the row unchanged; connected mode
 * inserts it and returns the stored shape.
 * @param {string} subject
 * @param {string} topic '' for a subject-only row
 * @param {{ id: string } | null} user
 * @returns {Promise<CustomTopicRow>}
 */
export async function saveCustomTopic(subject, topic, user) {
  const local = { id: `local-${subject}-${topic}`, userId: user ? user.id : '', subject, topic };
  if (!isConfigured()) return local;
  const client = await getSupabaseClient();
  if (!client) return local;
  const { data, error } = await client
    .from('custom_topics')
    .insert({ user_id: user ? user.id : null, subject, topic })
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Supabase returned no row for the saved custom topic.');
  return mapCustomTopicRow(/** @type {Record<string, unknown>} */ (data));
}

/**
 * True when the id belongs to one of the 165 seeded demo mistakes.
 * Seeded rows are shared demo data, never one user's submission, so they
 * can never be edited or deleted in demo mode.
 * @param {string} id
 */
export function isSeededMistakeId(id) {
  return MISTAKES.some((m) => m.id === id);
}

/**
 * Map the app-shaped fields present in a patch to `mistakes` columns.
 * Only fields present in the patch are written.
 * @param {Partial<import('../data/index.js').Mistake>} patch
 * @returns {Record<string, unknown>}
 */
function mistakePatchToRow(patch) {
  /** @type {Record<string, string>} */
  const fieldMap = {
    studentId: 'student_id',
    testId: 'test_id',
    subject: 'subject',
    topic: 'topic',
    question: 'question',
    marksLost: 'marks_lost',
    timeTakenSec: 'time_taken_sec',
    timeAllocatedSec: 'time_allocated_sec',
    rushed: 'rushed',
    misread: 'misread',
    knewConcept: 'knew_concept',
    slip: 'slip',
    detail: 'detail',
    type: 'type'
  };
  /** @type {Record<string, unknown>} */
  const row = {};
  for (const [key, column] of Object.entries(fieldMap)) {
    const value = patch[/** @type {keyof typeof patch} */ (key)];
    if (value !== undefined) row[column] = key === 'testId' && value === '' ? null : value;
  }
  return row;
}

/**
 * Update one of the user's own mistakes. Ownership is checked before
 * anything is written: connected mode reads the row's `created_by` and
 * throws unless it equals the signed-in user's id; demo mode throws for
 * seeded rows (only mistakes added in this session can be edited).
 * The patch is expected to already carry the engine's reclassification
 * (the caller runs classifyMistake first); the stored `type` is written
 * when the patch includes it. Demo mode returns the patch unchanged;
 * connected mode returns the stored row.
 * @param {string} id
 * @param {Partial<import('../data/index.js').Mistake>} patch
 * @param {{ id: string } | null} user
 * @returns {Promise<Partial<import('../data/index.js').Mistake>>}
 */
export async function updateMistake(id, patch, user) {
  if (!isConfigured()) {
    if (isSeededMistakeId(id)) {
      throw new Error(
        'Seeded demo mistakes cannot be edited — only mistakes you logged this session can be changed.'
      );
    }
    return { id, ...patch };
  }
  const client = await getSupabaseClient();
  if (!client) return { id, ...patch };
  const { data: existing, error: fetchError } = await client
    .from('mistakes')
    .select('created_by')
    .eq('code', id)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!existing) throw new Error(`No mistake found with id ${id}.`);
  if (!user || existing.created_by !== user.id) {
    throw new Error('You can only edit mistakes you logged.');
  }
  const { data, error } = await client
    .from('mistakes')
    .update(mistakePatchToRow(patch))
    .eq('code', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Supabase returned no row for the updated mistake.');
  return mapMistakeRow(/** @type {Record<string, unknown>} */ (data));
}

/**
 * Delete one of the user's own mistakes. Ownership is checked the same
 * way as updateMistake: connected mode requires the row's `created_by`
 * to equal the signed-in user's id; demo mode refuses seeded rows.
 * Returns the deleted id.
 * @param {string} id
 * @param {{ id: string } | null} user
 * @returns {Promise<string>}
 */
export async function deleteMistake(id, user) {
  if (!isConfigured()) {
    if (isSeededMistakeId(id)) {
      throw new Error(
        'Seeded demo mistakes cannot be deleted — only mistakes you logged this session can be removed.'
      );
    }
    return id;
  }
  const client = await getSupabaseClient();
  if (!client) return id;
  const { data: existing, error: fetchError } = await client
    .from('mistakes')
    .select('created_by')
    .eq('code', id)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!existing) throw new Error(`No mistake found with id ${id}.`);
  if (!user || existing.created_by !== user.id) {
    throw new Error('You can only delete mistakes you logged.');
  }
  const { error } = await client.from('mistakes').delete().eq('code', id);
  if (error) throw new Error(error.message);
  return id;
}

/**
 * Clean one custom subject/topic name: control characters stripped,
 * trimmed, 2–40 characters. Throws a clear Error when the name is too
 * short or too long (checked before any length cap, so over-long names
 * are rejected, not silently truncated).
 * @param {unknown} value
 * @returns {string}
 */
export function cleanTaxonomyName(value) {
  if (typeof value !== 'string') throw new Error('Name must be text.');
  const clean = sanitizeText(value, 1000);
  if (clean.length < TAXONOMY_NAME_MIN_LENGTH) {
    throw new Error(`Name must be at least ${TAXONOMY_NAME_MIN_LENGTH} characters.`);
  }
  if (clean.length > TAXONOMY_NAME_MAX_LENGTH) {
    throw new Error(`Name must be at most ${TAXONOMY_NAME_MAX_LENGTH} characters.`);
  }
  return clean;
}

/**
 * Validate a new custom subject name against the seeded subjects and the
 * user's existing custom subjects (case-insensitive), and the 20-subject
 * cap. Returns the cleaned name.
 * @param {unknown} name
 * @param {CustomTaxonomy} [taxonomy]
 * @returns {string}
 */
export function validateCustomSubject(name, taxonomy = emptyTaxonomy()) {
  const clean = cleanTaxonomyName(name);
  const lower = clean.toLowerCase();
  if (SUBJECTS.some((s) => s.toLowerCase() === lower)) {
    throw new Error(`"${clean}" is already a subject.`);
  }
  if (taxonomy.subjects.some((s) => s.toLowerCase() === lower)) {
    throw new Error(`"${clean}" is already one of your custom subjects.`);
  }
  if (taxonomy.subjects.length >= MAX_CUSTOM_SUBJECTS) {
    throw new Error(`You can add at most ${MAX_CUSTOM_SUBJECTS} custom subjects.`);
  }
  return clean;
}

/**
 * Validate a new custom topic name for a subject (seeded or custom)
 * against that subject's seeded and custom topics (case-insensitive),
 * and the 30-topics-per-subject cap. Returns the cleaned name.
 * @param {unknown} name
 * @param {string} subject
 * @param {CustomTaxonomy} [taxonomy]
 * @returns {string}
 */
export function validateCustomTopic(name, subject, taxonomy = emptyTaxonomy()) {
  const clean = cleanTaxonomyName(name);
  const isKnownSubject = SUBJECTS.includes(subject) || taxonomy.subjects.includes(subject);
  if (!isKnownSubject) throw new Error(`Unknown subject: ${String(subject)}.`);
  const lower = clean.toLowerCase();
  const seeded = TOPICS[subject] ?? [];
  if (seeded.some((t) => t.toLowerCase() === lower)) {
    throw new Error(`"${clean}" is already a topic in ${subject}.`);
  }
  const custom = taxonomy.topics[subject] ?? [];
  if (custom.some((t) => t.toLowerCase() === lower)) {
    throw new Error(`"${clean}" is already one of your custom topics in ${subject}.`);
  }
  if (custom.length >= MAX_CUSTOM_TOPICS_PER_SUBJECT) {
    throw new Error(
      `You can add at most ${MAX_CUSTOM_TOPICS_PER_SUBJECT} custom topics per subject.`
    );
  }
  return clean;
}

/**
 * Validate a mistake form before it reaches the engine or the store
 * (audit finding A3). Throws a clear Error on the first problem.
 * Returns a cleaned copy (trimmed text, control characters stripped).
 * Valid inputs pass through unchanged, so demo behaviour is identical.
 * A subject/topic is accepted when it is in the seeded lists OR in the
 * user's custom taxonomy (fourth argument, empty by default so existing
 * callers are unchanged).
 * @param {AddMistakeInput} form
 * @param {StudentRecord[]} students
 * @param {TestRecord[]} tests
 * @param {CustomTaxonomy} [customTaxonomy]
 * @returns {AddMistakeInput}
 */
export function validateMistakeInput(form, students, tests, customTaxonomy = emptyTaxonomy()) {
  if (!students.some((s) => s.id === form.studentId)) {
    throw new Error(`Unknown student: ${String(form.studentId)}.`);
  }
  if (!SUBJECTS.includes(form.subject) && !customTaxonomy.subjects.includes(form.subject)) {
    throw new Error(`Unknown subject: ${String(form.subject)}.`);
  }
  if (!tests.some((t) => t.id === form.testId)) {
    throw new Error(`Unknown test: ${String(form.testId)}.`);
  }
  const topics = [...(TOPICS[form.subject] ?? []), ...(customTaxonomy.topics[form.subject] ?? [])];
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

// ---------------------------------------------------------------------------
// Teacher helpers (Phase 3: teacher dashboard). Additive only — the
// mistake/taxonomy functions above are untouched.
// ---------------------------------------------------------------------------

/**
 * Load the signed-in teacher's assignments (migration 004). Demo mode
 * has no stored assignments, so it returns an empty list; connected
 * mode reads the `assignments` table (RLS returns only the teacher's
 * own rows). A missing table (migration 004 not applied yet) is
 * treated as an empty list rather than failing the page.
 * @returns {Promise<AssignmentRecord[]>}
 */
export async function loadAssignments() {
  if (!isConfigured()) return [];
  const client = await getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('assignments')
    .select('id, teacher_id, test_id, due_date, student_ids, created_at')
    .order('due_date');
  if (error) return [];
  return /** @type {Record<string, unknown>[]} */ (data ?? []).map(mapAssignmentRow);
}

/**
 * Persist one student. Demo mode is a no-op that returns the student
 * unchanged (the page keeps it in local state); connected mode
 * inserts the row with the teacher as `created_by` and returns the
 * stored shape.
 * @param {StudentRecord} student
 * @param {{ id: string } | null} user
 * @returns {Promise<StudentRecord>}
 */
export async function saveStudent(student, user) {
  if (!isConfigured()) return student;
  const client = await getSupabaseClient();
  if (!client) return student;
  const { data, error } = await client
    .from('students')
    .insert({ name: student.name, grade: student.grade, created_by: user ? user.id : null })
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Supabase returned no row for the saved student.');
  return mapStudentRow(/** @type {Record<string, unknown>} */ (data));
}

/**
 * Persist one test. Same demo/connected split as saveStudent.
 * @param {TestRecord} test
 * @param {{ id: string } | null} user
 * @returns {Promise<TestRecord>}
 */
export async function saveTest(test, user) {
  if (!isConfigured()) return test;
  const client = await getSupabaseClient();
  if (!client) return test;
  const { data, error } = await client
    .from('tests')
    .insert({
      name: test.name,
      date: test.date === '' ? null : test.date,
      total_marks: test.totalMarks,
      created_by: user ? user.id : null
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Supabase returned no row for the saved test.');
  return mapTestRow(/** @type {Record<string, unknown>} */ (data));
}

/**
 * Persist one assignment. Same demo/connected split as saveStudent.
 * @param {AssignmentRecord} assignment
 * @param {{ id: string } | null} user
 * @returns {Promise<AssignmentRecord>}
 */
export async function saveAssignment(assignment, user) {
  if (!isConfigured()) return assignment;
  const client = await getSupabaseClient();
  if (!client) return assignment;
  const { data, error } = await client
    .from('assignments')
    .insert({
      teacher_id: user ? user.id : assignment.teacherId,
      test_id: assignment.testId,
      due_date: assignment.dueDate === '' ? null : assignment.dueDate,
      student_ids: assignment.studentIds
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Supabase returned no row for the saved assignment.');
  return mapAssignmentRow(/** @type {Record<string, unknown>} */ (data));
}

/**
 * Delete one of the teacher's own students. Ownership is checked the
 * same way as deleteMistake: connected mode reads the row's
 * `created_by` and throws unless it equals the signed-in user's id;
 * demo mode refuses seeded rows (only students added in this session
 * can be removed). Deleting a student also deletes their logged
 * mistakes (the database cascades) — the page's confirm step says so.
 * Returns the deleted id.
 * @param {string} id
 * @param {{ id: string } | null} user
 * @returns {Promise<string>}
 */
export async function deleteStudent(id, user) {
  if (!isConfigured()) {
    if (STUDENTS.some((s) => s.id === id)) {
      throw new Error(
        'Seeded demo students cannot be removed — only students you added this session can be removed.'
      );
    }
    return id;
  }
  const client = await getSupabaseClient();
  if (!client) return id;
  const { data: existing, error: fetchError } = await client
    .from('students')
    .select('created_by')
    .eq('id', id)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!existing) throw new Error(`No student found with id ${id}.`);
  if (!user || existing.created_by !== user.id) {
    throw new Error('You can only remove students you added.');
  }
  const { error } = await client.from('students').delete().eq('id', id);
  if (error) throw new Error(error.message);
  return id;
}

// ---------------------------------------------------------------------------
// Teacher feedback + parent links + teacher assignments (migration 006).
// Additive only — the mistake/taxonomy/assignment functions above are
// untouched. Same demo/connected split: demo mode uses the localStorage
// feedback store (feedback.js) and empty link lists; connected mode
// reads/writes the `feedback`, `parent_links` and `teacher_assignments`
// tables. A missing table (migration 006 not applied yet) is treated
// as an empty list rather than failing the page.
// ---------------------------------------------------------------------------

/**
 * Map one `parent_links` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {ParentLink}
 */
export function mapParentLinkRow(row) {
  return { parentId: stringField(row, 'parent_id'), studentId: stringField(row, 'student_id') };
}

/**
 * Map one `teacher_assignments` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {TeacherAssignmentLink}
 */
export function mapTeacherAssignmentRow(row) {
  return {
    teacherId: stringField(row, 'teacher_id'),
    studentId: stringField(row, 'student_id')
  };
}

/**
 * Load every teacher feedback row, newest first. Demo mode returns the
 * localStorage list (seeded demo entries when nothing is stored);
 * connected mode reads the `feedback` table. A missing table
 * (migration 006 not applied yet) returns [] instead of throwing.
 * @returns {Promise<Feedback[]>}
 */
export async function loadFeedback() {
  if (!isConfigured()) return loadDemoFeedback();
  const client = await getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client
    .from('feedback')
    .select('id, student_id, teacher_id, teacher_name, body, created_at')
    .order('created_at', { ascending: false });
  if (error) return [];
  return /** @type {Record<string, unknown>[]} */ (data ?? []).map(mapFeedbackRow);
}

/**
 * Persist one teacher feedback note. Demo mode validates the student
 * against the seeded roster and writes to localStorage (teacher name
 * falls back to 'Demo Teacher'); connected mode trusts the database
 * foreign key for the student but still validates the body, then
 * inserts the row and returns the stored shape. A failed insert
 * throws the Supabase error message — the caller appends nothing.
 * @param {FeedbackInput} input
 * @param {{ id: string, display_name?: string | null, email?: string } | null} user
 * @returns {Promise<Feedback>}
 */
export async function saveFeedback(input, user) {
  if (!isConfigured()) {
    const clean = validateFeedbackInput(input, STUDENTS);
    const entry = {
      id: makeFeedbackId(),
      studentId: clean.studentId,
      teacherId: user && typeof user.id === 'string' ? user.id : '',
      teacherName: feedbackTeacherName(user) || 'Demo Teacher',
      body: clean.body,
      createdAt: new Date().toISOString()
    };
    return saveDemoFeedback(entry);
  }
  const body = validateFeedbackBody(input.body);
  const client = await getSupabaseClient();
  if (!client) {
    // Unreachable in practice (isConfigured() is true here), but mirror
    // saveMistake's no-op fallback instead of throwing.
    return {
      id: makeFeedbackId(),
      studentId: typeof input.studentId === 'string' ? input.studentId : '',
      teacherId: user && typeof user.id === 'string' ? user.id : '',
      teacherName: feedbackTeacherName(user),
      body,
      createdAt: new Date().toISOString()
    };
  }
  const { data, error } = await client
    .from('feedback')
    .insert({
      student_id: input.studentId,
      teacher_id: user ? user.id : null,
      teacher_name: feedbackTeacherName(user),
      body
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Supabase returned no row for the saved feedback.');
  return mapFeedbackRow(/** @type {Record<string, unknown>} */ (data));
}

/**
 * Load the parent → student links. Demo mode returns []: demo parent
 * linking is fixed (demo parent ↔ S01) and handled in the auth layer,
 * not here. Connected mode reads the `parent_links` table (RLS
 * returns only the rows the caller may see); a missing table
 * (migration 006 not applied yet) returns [] instead of throwing.
 * @returns {Promise<ParentLink[]>}
 */
export async function loadParentLinks() {
  if (!isConfigured()) return [];
  const client = await getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client.from('parent_links').select('parent_id, student_id');
  if (error) return [];
  return /** @type {Record<string, unknown>[]} */ (data ?? []).map(mapParentLinkRow);
}

/**
 * Load the teacher → student assignment links. Demo mode returns []:
 * the demo teacher sees the whole class, and the dashboards treat an
 * empty list in demo mode as "all students". Connected mode reads the
 * `teacher_assignments` table (RLS returns only the teacher's own
 * rows); a missing table (migration 006 not applied yet) returns []
 * instead of throwing.
 * @returns {Promise<TeacherAssignmentLink[]>}
 */
export async function loadTeacherAssignments() {
  if (!isConfigured()) return [];
  const client = await getSupabaseClient();
  if (!client) return [];
  const { data, error } = await client.from('teacher_assignments').select('teacher_id, student_id');
  if (error) return [];
  return /** @type {Record<string, unknown>[]} */ (data ?? []).map(mapTeacherAssignmentRow);
}

/**
 * @file Teacher feedback for Elite Force.
 *
 * Pure validation plus the demo-mode store. Feedback is real data,
 * never invented: in demo mode it lives in localStorage (seeded with
 * two clearly-demo entries when nothing is stored yet); in connected
 * mode it lives in the `feedback` table (migration 006) and this
 * module only validates and maps — see `loadFeedback` / `saveFeedback`
 * in store.js. Every feedback write is also written to the audit
 * chain by the caller (AppContext.addFeedback).
 */
import { sanitizeText } from './auth.js';

/**
 * @typedef {Object} Feedback
 * @property {string} id
 * @property {string} studentId
 * @property {string} teacherId
 * @property {string} teacherName
 * @property {string} body
 * @property {string} createdAt ISO timestamp
 */

/** Feedback body: at most 500 characters (checked, never truncated). */
export const MAX_FEEDBACK_LENGTH = 500;

/** localStorage key for the demo-mode feedback list. */
export const FEEDBACK_STORAGE_KEY = 'elite-force-feedback';

/**
 * Demo teacher id used for the seeded entries. It matches the id of
 * the demo teacher preview (see demoAuth.demoTeacherUser).
 */
export const DEMO_TEACHER_ID = 'demo-teacher';

/** Display name of the demo teacher preview. */
export const DEMO_TEACHER_NAME = 'Demo Teacher';

/**
 * A new feedback id. Time-based with a random suffix, so two notes
 * written in the same millisecond never collide.
 * @returns {string}
 */
export function makeFeedbackId() {
  return `FB-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The display name (or email fallback) to record as the feedback
 * author. Returns '' when the user carries neither.
 * @param {{ display_name?: string | null, email?: string } | null | undefined} user
 * @returns {string}
 */
export function feedbackTeacherName(user) {
  if (user && typeof user.display_name === 'string' && user.display_name.trim() !== '') {
    return user.display_name.trim();
  }
  if (user && typeof user.email === 'string' && user.email.trim() !== '') {
    return user.email.trim();
  }
  return '';
}

/**
 * Clean one feedback body: control characters stripped, trimmed.
 * Throws a clear Error when the body is empty or over the 500
 * character limit — the length is checked BEFORE any truncation, so
 * over-long feedback is rejected, not silently cut short.
 * @param {unknown} body
 * @returns {string}
 */
export function validateFeedbackBody(body) {
  const clean = sanitizeText(body, 10000);
  if (clean.length === 0) throw new Error('Write some feedback first.');
  if (clean.length > MAX_FEEDBACK_LENGTH) {
    throw new Error(`Feedback must be at most ${MAX_FEEDBACK_LENGTH} characters.`);
  }
  return clean;
}

/**
 * Validate a feedback write against the student roster. Throws when
 * the student is unknown or the body is empty / over-long. Returns a
 * cleaned copy ({studentId, body}).
 * @param {{ studentId: unknown, body: unknown }} input
 * @param {{ id: string }[]} students
 * @returns {{ studentId: string, body: string }}
 */
export function validateFeedbackInput(input, students) {
  const studentId = typeof input?.studentId === 'string' ? input.studentId : '';
  if (!Array.isArray(students) || !students.some((s) => s.id === studentId)) {
    throw new Error(`Unknown student: ${String(studentId)}.`);
  }
  return { studentId, body: validateFeedbackBody(input?.body) };
}

/**
 * The seeded demo feedback, newest first. Two entries, clearly demo:
 * the demo teacher's notes for Aarav (S01) and Diya (S02). A fresh
 * copy is returned every time, so callers can never mutate the seed.
 * @returns {Feedback[]}
 */
export function seededFeedback() {
  return [
    {
      id: 'FB-SEED-2',
      studentId: 'S02',
      teacherId: DEMO_TEACHER_ID,
      teacherName: DEMO_TEACHER_NAME,
      body: 'Sign errors under time pressure — slow down on the last step and re-check the sign before submitting.',
      createdAt: '2026-11-30T11:00:00.000Z'
    },
    {
      id: 'FB-SEED-1',
      studentId: 'S01',
      teacherId: DEMO_TEACHER_ID,
      teacherName: DEMO_TEACHER_NAME,
      body: 'Algebra basics need a rebuild — practise solving one-variable equations for 15 minutes a day, and re-check each step before moving on.',
      createdAt: '2026-11-30T10:00:00.000Z'
    }
  ];
}

/**
 * @param {unknown} value
 * @returns {value is Feedback}
 */
function isFeedback(value) {
  if (!value || typeof value !== 'object') return false;
  const row = /** @type {Record<string, unknown>} */ (value);
  return (
    typeof row.id === 'string' &&
    typeof row.studentId === 'string' &&
    typeof row.teacherId === 'string' &&
    typeof row.teacherName === 'string' &&
    typeof row.body === 'string' &&
    typeof row.createdAt === 'string'
  );
}

/**
 * Load the demo-mode feedback list: the stored list when one exists,
 * otherwise the seeded demo entries. Reads are newest first. Blocked
 * storage or a corrupt stored value falls back to the seed — the page
 * never fails because localStorage did.
 * @returns {Feedback[]}
 */
export function loadDemoFeedback() {
  try {
    const raw = localStorage.getItem(FEEDBACK_STORAGE_KEY);
    if (!raw) return seededFeedback();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seededFeedback();
    const rows = parsed.filter(isFeedback);
    return rows.length === parsed.length ? rows : seededFeedback();
  } catch {
    return seededFeedback();
  }
}

/**
 * Persist one feedback entry in demo mode and return it unchanged.
 * The stored list stays newest first (the entry is prepended), and a
 * re-save of the same id replaces the old copy instead of duplicating
 * it. Blocked storage is tolerated: the entry still returns, it just
 * will not survive a refresh.
 * @param {Feedback} entry
 * @returns {Feedback}
 */
export function saveDemoFeedback(entry) {
  const current = loadDemoFeedback();
  const next = [entry, ...current.filter((f) => f.id !== entry.id)];
  try {
    localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode / blocked storage: the entry is still returned.
  }
  return entry;
}

/**
 * The feedback rows for one student, newest first.
 * @param {Feedback[]} list
 * @param {string} studentId
 * @returns {Feedback[]}
 */
export function feedbackForStudent(list, studentId) {
  return (Array.isArray(list) ? list : [])
    .filter((f) => f.studentId === studentId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Map one `feedback` row from the database to the app's shape.
 * @param {Record<string, unknown>} row
 * @returns {Feedback}
 */
export function mapFeedbackRow(row) {
  return {
    id: stringField(row, 'id'),
    studentId: stringField(row, 'student_id'),
    teacherId: stringField(row, 'teacher_id'),
    teacherName: stringField(row, 'teacher_name'),
    body: stringField(row, 'body'),
    createdAt: stringField(row, 'created_at')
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

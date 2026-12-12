/**
 * @file Role scoping for Elite Force (auth + roles layer).
 *
 * Pure helpers — no React, no I/O, no storage. Every page that shows
 * mistake data should scope through here so a student only ever sees
 * their own mistakes, a parent only their linked child's, and a teacher
 * only the students assigned to them (or the whole demo class when no
 * assignment list is given, e.g. demo mode).
 *
 * A "student" here is an id string ('S01' … 'S08'). The `students`
 * argument is the demo class list (objects with an `id`, as in
 * `STUDENTS` from data/index.js); a plain array of id strings is also
 * accepted. `assignedIds` is the teacher's assigned student ids, or
 * null/undefined when there is no assignment list.
 */

/**
 * @typedef {Object} RoleProfile
 * @property {'student' | 'teacher' | 'parent' | string | null} [role]
 * @property {string | null} [student_id]
 */

/** @param {unknown} role */
export function isParentRole(role) {
  return role === 'parent';
}

/**
 * The single student id this profile is scoped to, if any. Students
 * see themselves, parents see their linked child, teachers are not
 * scoped to one student.
 * @param {RoleProfile | null | undefined} profile
 * @returns {string | null}
 */
export function scopedStudentId(profile) {
  if (!profile) return null;
  if (profile.role === 'student' || profile.role === 'parent') {
    return typeof profile.student_id === 'string' && profile.student_id !== ''
      ? profile.student_id
      : null;
  }
  return null;
}

/**
 * @param {Array<{ id: string } | string> | null | undefined} students
 * @returns {string[]}
 */
function studentIds(students) {
  if (!Array.isArray(students)) return [];
  const ids = [];
  for (const s of students) {
    if (typeof s === 'string') {
      if (s !== '') ids.push(s);
    } else if (s && typeof s.id === 'string' && s.id !== '') {
      ids.push(s.id);
    }
  }
  return ids;
}

/**
 * The student ids this profile may see.
 * - student: [own id] if it exists in `students`, else [].
 * - parent: [linked child id] if it exists in `students`, else [].
 * - teacher: `assignedIds` when an array is given (intersected with
 *   the roster, de-duplicated), all student ids when null/undefined
 *   (demo mode passes null = whole demo class), and [] for any other
 *   malformed value — a broken assignment list fails closed, never
 *   open to the whole class.
 * - nobody / unknown role: [].
 * @param {RoleProfile | null | undefined} profile
 * @param {Array<{ id: string } | string> | null | undefined} students
 * @param {string[] | null | undefined} assignedIds
 * @returns {string[]}
 */
export function visibleStudentIds(profile, students, assignedIds) {
  if (!profile) return [];
  const allIds = studentIds(students);
  if (profile.role === 'student' || profile.role === 'parent') {
    const own = scopedStudentId(profile);
    return own && allIds.includes(own) ? [own] : [];
  }
  if (profile.role === 'teacher') {
    if (assignedIds === null || assignedIds === undefined) return allIds;
    if (!Array.isArray(assignedIds)) return [];
    const assigned = new Set(assignedIds);
    return allIds.filter((id) => assigned.has(id));
  }
  return [];
}

/**
 * Whether this profile may view one student's data.
 * @param {RoleProfile | null | undefined} profile
 * @param {string} studentId
 * @param {Array<{ id: string } | string> | null | undefined} students
 * @param {string[] | null | undefined} assignedIds
 * @returns {boolean}
 */
export function canViewStudent(profile, studentId, students, assignedIds) {
  return visibleStudentIds(profile, students, assignedIds).includes(studentId);
}

/**
 * Filter a mistake log down to the mistakes this profile may see.
 * Mistakes are matched on their `studentId` field.
 * @param {Array<{ studentId: string }>} mistakes
 * @param {RoleProfile | null | undefined} profile
 * @param {Array<{ id: string } | string> | null | undefined} students
 * @param {string[] | null | undefined} assignedIds
 * @returns {Array<{ studentId: string }>}
 */
export function filterMistakesForRole(mistakes, profile, students, assignedIds) {
  const visible = new Set(visibleStudentIds(profile, students, assignedIds));
  return (Array.isArray(mistakes) ? mistakes : []).filter(
    (m) => m && typeof m === 'object' && visible.has(m.studentId)
  );
}

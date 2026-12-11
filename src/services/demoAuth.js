/**
 * @file Demo login for Elite Force.
 *
 * Works WITHOUT a Supabase project, so the sign-in form is usable in
 * demo mode. The credentials are demo-only and the session holds no
 * real data — demo mode only ever shows the seeded demo records. Do
 * NOT reuse these credentials for a real account; when Supabase is
 * configured, real email + password accounts replace this login.
 * There are three demo logins: a student (`123456789`), a teacher
 * preview (`teacher`), and a parent preview (`parent`, linked to
 * Aarav Sharma, S01).
 */

export const DEMO_USERNAME = '123456789';
export const DEMO_PASSWORD = '0000';

// Demo teacher preview: the only teacher sign-in that exists without
// Supabase. It shows the teacher pages against the seeded demo class
// so the portal can be tried end to end. Real teacher access (connected
// mode) is granted by a school admin only — this login never touches
// real data or real accounts.
export const DEMO_TEACHER_USERNAME = 'teacher';
export const DEMO_TEACHER_PASSWORD = '0000';

// Demo parent preview: the parent of Aarav Sharma (S01). It shows the
// portal scoped to that one child, so the parent view can be tried end
// to end. Real parent access (connected mode) is granted by a school
// admin only — this login never touches real data or real accounts.
export const DEMO_PARENT_USERNAME = 'parent';
export const DEMO_PARENT_PASSWORD = '0000';

const STORAGE_KEY = 'elite-force-demo-session';

/**
 * Check demo credentials. The username is compared trimmed; the
 * password is compared exactly (no trimming — a password is typed).
 * @param {unknown} username
 * @param {unknown} password
 * @returns {{ ok: boolean, message: string, role: 'student' | 'teacher' | 'parent' | null }}
 */
export function validateDemoLogin(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') {
    return { ok: false, message: 'Enter your username and password.', role: null };
  }
  if (username.trim() === DEMO_USERNAME && password === DEMO_PASSWORD) {
    return { ok: true, message: '', role: 'student' };
  }
  if (username.trim() === DEMO_TEACHER_USERNAME && password === DEMO_TEACHER_PASSWORD) {
    return { ok: true, message: '', role: 'teacher' };
  }
  if (username.trim() === DEMO_PARENT_USERNAME && password === DEMO_PARENT_PASSWORD) {
    return { ok: true, message: '', role: 'parent' };
  }
  return { ok: false, message: 'Wrong username or password.', role: null };
}

/** @returns {import('./auth.js').AuthUser} */
export function demoUser() {
  return { id: 'demo-user', email: DEMO_USERNAME };
}

/** @returns {import('./auth.js').Profile} */
export function demoProfile() {
  return {
    id: 'demo-user',
    email: DEMO_USERNAME,
    display_name: 'Demo Student',
    role: 'student',
    student_id: 'S01'
  };
}

/** @returns {import('./auth.js').AuthUser} */
export function demoTeacherUser() {
  return { id: 'demo-teacher', email: DEMO_TEACHER_USERNAME };
}

/** @returns {import('./auth.js').Profile} */
export function demoTeacherProfile() {
  return {
    id: 'demo-teacher',
    email: DEMO_TEACHER_USERNAME,
    display_name: 'Demo Teacher',
    role: 'teacher',
    student_id: null
  };
}

/** @returns {import('./auth.js').AuthUser} */
export function demoParentUser() {
  return { id: 'demo-parent', email: DEMO_PARENT_USERNAME };
}

/** @returns {import('./auth.js').Profile} */
export function demoParentProfile() {
  return {
    id: 'demo-parent',
    email: DEMO_PARENT_USERNAME,
    display_name: 'Demo Parent',
    role: 'parent',
    student_id: 'S01'
  };
}

/** @param {'student' | 'teacher' | 'parent'} [role] */
export function saveDemoSession(role = 'student') {
  try {
    localStorage.setItem(STORAGE_KEY, role);
  } catch {
    // Private mode / blocked storage: the session just won't survive a refresh.
  }
}

/** @returns {'student' | 'teacher' | 'parent' | null} */
export function getDemoSession() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === 'teacher') return 'teacher';
    if (value === 'parent') return 'parent';
    // '1' is the pre-teacher format: a student session.
    if (value === 'student' || value === '1') return 'student';
    return null;
  } catch {
    return null;
  }
}

export function hasDemoSession() {
  return getDemoSession() !== null;
}

export function clearDemoSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

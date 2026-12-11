/**
 * @file Demo login for Elite Force.
 *
 * Works WITHOUT a Supabase project, so the sign-in form is usable in
 * demo mode. The credentials are demo-only and the session is always a
 * student: it never grants teacher access and it holds no real data —
 * demo mode only ever shows the seeded demo records. Do NOT reuse these
 * credentials for a real account; when Supabase is configured, real
 * email + password accounts (created as students) replace this login.
 */

export const DEMO_USERNAME = '123456789';
export const DEMO_PASSWORD = '0000';

const STORAGE_KEY = 'elite-force-demo-session';

/**
 * Check demo credentials. The username is compared trimmed; the
 * password is compared exactly (no trimming — a password is typed).
 * @param {unknown} username
 * @param {unknown} password
 * @returns {{ ok: boolean, message: string }}
 */
export function validateDemoLogin(username, password) {
  if (typeof username !== 'string' || typeof password !== 'string') {
    return { ok: false, message: 'Enter your username and password.' };
  }
  if (username.trim() !== DEMO_USERNAME || password !== DEMO_PASSWORD) {
    return { ok: false, message: 'Wrong username or password.' };
  }
  return { ok: true, message: '' };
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
    student_id: null
  };
}

export function saveDemoSession() {
  try {
    localStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Private mode / blocked storage: the session just won't survive a refresh.
  }
}

export function hasDemoSession() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearDemoSession() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

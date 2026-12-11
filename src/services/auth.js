/**
 * @file Supabase Auth for Elite Force (Phase 1).
 *
 * Email + password sign-up / sign-in / sign-out through the lazily
 * loaded Supabase client. Every function throws a plain Error with the
 * message the UI should show when the call fails, and throws
 * "Supabase is not configured" when the app is running in demo mode.
 * The profile row is created by the `handle_new_user()` database
 * trigger on signup — the app only reads it afterwards, never writes it.
 */
import { getSupabaseClient } from './supabase.js';

/**
 * @typedef {Object} AuthUser
 * @property {string} id
 * @property {string} email
 */

/**
 * @typedef {Object} Profile
 * @property {string} id
 * @property {string} email
 * @property {string | null} display_name
 * @property {'teacher' | 'student' | 'parent'} role
 * @property {string | null} student_id
 */

/**
 * @typedef {Object} SignUpInput
 * @property {string} email
 * @property {string} password
 * @property {string} displayName
 * @property {'teacher' | 'student' | 'parent'} role
 */

/**
 * @typedef {Object} AuthResult
 * @property {AuthUser | null} user
 * @property {boolean} needsConfirmation true when email confirmation is on and no session was issued
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/**
 * Strip control characters, trim, and cap the length. Same sanitizing
 * pattern used for every user-supplied text field in this phase.
 * Kept as a code-point loop on purpose: a regex for C0 controls trips
 * eslint's no-control-regex rule whether written as a literal or as a
 * RegExp string.
 * @param {unknown} value
 * @param {number} maxLength
 * @returns {string}
 */
export function sanitizeText(value, maxLength) {
  if (typeof value !== 'string') return '';
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    // Keep everything from space (0x20) up, except DEL (0x7F).
    if (code >= 0x20 && code !== 0x7f) out += ch;
  }
  return out.trim().slice(0, maxLength);
}

/** @param {string} email */
export function isValidEmail(email) {
  const clean = sanitizeText(email, 254);
  return clean.length > 0 && clean.length <= 254 && EMAIL_PATTERN.test(clean);
}

/**
 * Password rule for Phase 1: at least 8 characters.
 * @param {string} password
 * @returns {{ ok: boolean, message: string }}
 */
export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return {
      ok: false,
      message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`
    };
  }
  return { ok: true, message: '' };
}

/**
 * @param {unknown} value
 * @returns {'teacher' | 'student' | 'parent' | null}
 */
export function normalizeRole(value) {
  return value === 'teacher' || value === 'student' || value === 'parent' ? value : null;
}

/** @param {unknown} role */
export function isTeacherRole(role) {
  return role === 'teacher';
}

/** @param {unknown} role */
export function isStudentRole(role) {
  return role === 'student';
}

/** @param {unknown} role */
export function isParentRole(role) {
  return role === 'parent';
}

/**
 * @param {unknown} err
 * @returns {string}
 */
function errorMessage(err) {
  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong. Please try again.';
}

/**
 * Sign up with email + password. The display name and role are stored as
 * sign-up metadata, which the `handle_new_user()` trigger copies into
 * the profiles row.
 * @param {SignUpInput} input
 * @returns {Promise<AuthResult>}
 */
export async function signUp(input) {
  const email = sanitizeText(input.email, 254);
  const displayName = sanitizeText(input.displayName, 80);
  const role = normalizeRole(input.role) ?? 'student';
  if (!isValidEmail(email)) throw new Error('Enter a valid email address.');
  const passwordCheck = validatePassword(input.password);
  if (!passwordCheck.ok) throw new Error(passwordCheck.message);
  const client = await getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured — the app is running in demo mode.');
  const { data, error } = await client.auth.signUp({
    email,
    password: input.password,
    options: { data: { display_name: displayName, role } }
  });
  if (error) throw new Error(errorMessage(error));
  const user = data.user ? { id: data.user.id, email: data.user.email ?? email } : null;
  return { user, needsConfirmation: !data.session };
}

/**
 * @param {string} email
 * @param {string} password
 * @returns {Promise<AuthResult>}
 */
export async function signIn(email, password) {
  const cleanEmail = sanitizeText(email, 254);
  if (!isValidEmail(cleanEmail)) throw new Error('Enter a valid email address.');
  const client = await getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured — the app is running in demo mode.');
  const { data, error } = await client.auth.signInWithPassword({
    email: cleanEmail,
    password
  });
  if (error) throw new Error(errorMessage(error));
  const user = data.user ? { id: data.user.id, email: data.user.email ?? cleanEmail } : null;
  return { user, needsConfirmation: false };
}

export async function signOut() {
  const client = await getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) throw new Error(errorMessage(error));
}

/** @returns {Promise<AuthUser | null>} */
export async function getSession() {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error) throw new Error(errorMessage(error));
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email ?? '' } : null;
}

/**
 * Read the profiles row for a user (created by the signup trigger).
 * Returns null when no profile row exists yet.
 * @param {string} userId
 * @returns {Promise<Profile | null>}
 */
export async function getProfile(userId) {
  const client = await getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from('profiles')
    .select('id, email, display_name, role, student_id')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(errorMessage(error));
  if (!data) return null;
  return {
    id: String(data.id),
    email: typeof data.email === 'string' ? data.email : '',
    display_name: typeof data.display_name === 'string' ? data.display_name : null,
    role: normalizeRole(data.role) ?? 'student',
    student_id: typeof data.student_id === 'string' ? data.student_id : null
  };
}

/**
 * Subscribe to auth changes. Returns an unsubscribe function.
 * @param {(user: AuthUser | null) => void} callback
 * @returns {Promise<() => void>}
 */
export async function onAuthStateChange(callback) {
  const client = await getSupabaseClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    const user = session?.user;
    callback(user ? { id: user.id, email: user.email ?? '' } : null);
  });
  return () => data.subscription.unsubscribe();
}

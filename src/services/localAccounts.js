/**
 * @file Local accounts for Elite Force (demo mode only).
 *
 * Lets anyone create an account with their own email (their Gmail) and
 * a password they choose — no Supabase project needed. Accounts live
 * in this browser's localStorage and are students or parents, never
 * teachers: teacher accounts are granted by a school admin. A parent
 * account is linked to one child (a student id from the demo class).
 * Passwords are never stored in plain text: each account keeps a
 * random salt and a SHA-256(salt + ':' + password) hash.
 *
 * Permissive Gmail sign-in (demo mode only): signing in with an email
 * that has NO registered local account does not create an account and
 * does not check any password — any email shape `something@something`
 * and any password signs in as a transient identity for this visit
 * only. No password is stored for it, anywhere. A registered account
 * still checks its stored password hash exactly as before.
 *
 * When Supabase is configured, this file is not used — real accounts
 * come from Supabase Auth instead (see services/auth.js).
 */
import { STUDENTS } from '../data/index.js';
import { sha256 } from './audit.js';
import { isValidEmail, sanitizeText, validatePassword } from './auth.js';

const ACCOUNTS_KEY = 'elite-force-local-accounts';
const SESSION_KEY = 'elite-force-local-session';
const PERMISSIVE_SESSION_KEY = 'elite-force-permissive-session';

// Akshith's own sign-in: entering with this email shows the student
// details the teacher assigned — Aarav Sharma (S01), the demo student
// the teacher's feedback and assignments are recorded for — instead of
// the unlinked "no student linked" screen every other student email
// gets. Demo mode only; connected (Supabase) mode keeps real account
// checks and links (see services/auth.js).
const TEACHER_ASSIGNED_EMAIL = 'akshithkheeran@gmail.com';
const TEACHER_ASSIGNED_STUDENT_ID = 'S01';

/**
 * The teacher-assigned student id for this email + role, or null.
 * @param {string} email already sanitized + lower-cased
 * @param {string} role
 * @returns {string | null}
 */
function teacherAssignedStudentId(email, role) {
  return email === TEACHER_ASSIGNED_EMAIL && role === 'student'
    ? TEACHER_ASSIGNED_STUDENT_ID
    : null;
}

/**
 * @typedef {Object} LocalAccount
 * @property {string} id
 * @property {string} email
 * @property {string} display_name
 * @property {'student' | 'parent'} role
 * @property {string | null} studentId linked student id (a parent's child, or the teacher-assigned student for the owner's email), null otherwise
 * @property {string | null} student_id same as studentId (Profile shape)
 * @property {string} created_at
 */

/**
 * @typedef {Object} StoredLocalAccount
 * @property {string} id
 * @property {string} email
 * @property {string} display_name
 * @property {'student' | 'parent'} role
 * @property {string | null} student_id linked student id (a parent's child, or the teacher-assigned student for the owner's email), null otherwise
 * @property {string} salt
 * @property {string} password_hash
 * @property {string} created_at
 */

function randomHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** @returns {StoredLocalAccount[]} */
function readAccounts() {
  try {
    const raw = localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (a) =>
        a &&
        typeof a.email === 'string' &&
        typeof a.salt === 'string' &&
        typeof a.password_hash === 'string'
    );
  } catch {
    return [];
  }
}

/** @param {StoredLocalAccount[]} accounts */
function writeAccounts(accounts) {
  try {
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
  } catch {
    // Private mode / blocked storage: accounts just won't persist.
  }
}

/** @param {StoredLocalAccount} account @returns {LocalAccount} */
function toPublicAccount(account) {
  const storedId =
    typeof account.student_id === 'string' && account.student_id !== ''
      ? account.student_id
      : null;
  const role = account.role === 'parent' ? 'parent' : 'student';
  // A registered account created before the teacher-assigned link
  // existed has no stored student id; the link still applies.
  const studentId =
    storedId ?? teacherAssignedStudentId(account.email.toLowerCase(), role);
  return {
    id: account.id,
    email: account.email,
    display_name: account.display_name,
    role,
    studentId,
    student_id: studentId,
    created_at: account.created_at
  };
}

/**
 * @param {string} salt
 * @param {string} password
 * @returns {string}
 */
function hashPassword(salt, password) {
  return sha256(`${salt}:${password}`);
}

/**
 * The linked child id for a parent account. Throws when none is given
 * or it is not a student in the demo class.
 * @param {unknown} studentId
 * @returns {string}
 */
function requireLinkedChild(studentId) {
  const id = typeof studentId === 'string' ? studentId.trim() : '';
  if (!id || !STUDENTS.some((s) => s.id === id)) {
    throw new Error('Choose the child this parent account is linked to.');
  }
  return id;
}

/**
 * Create a local account with the user's own email and chosen password.
 * Students need no linked child; parents must pick one; teacher
 * accounts cannot be created here — they are granted by a school admin.
 * @param {{ email: string, password: string, displayName?: string, role?: 'student' | 'parent' | 'teacher', studentId?: string | null, student_id?: string | null }} input
 * @returns {LocalAccount}
 */
export function createLocalAccount(input) {
  const email = sanitizeText(input.email, 254).toLowerCase();
  if (!isValidEmail(email)) throw new Error('Enter a valid email address.');
  const passwordCheck = validatePassword(input.password);
  if (!passwordCheck.ok) throw new Error(passwordCheck.message);
  const requestedRole = input.role ?? 'student';
  if (requestedRole === 'teacher') {
    throw new Error('Teacher accounts are granted by a school admin.');
  }
  const role = requestedRole === 'parent' ? 'parent' : 'student';
  const studentId =
    role === 'parent'
      ? requireLinkedChild(input.studentId ?? input.student_id ?? null)
      : teacherAssignedStudentId(email, role);
  const accounts = readAccounts();
  if (accounts.some((a) => a.email.toLowerCase() === email)) {
    throw new Error('An account with this email already exists. Sign in instead.');
  }
  const salt = randomHex();
  /** @type {StoredLocalAccount} */
  const account = {
    id: `local-${randomHex(8)}`,
    email,
    display_name: sanitizeText(input.displayName || '', 80) || email.split('@')[0] || 'Student',
    role,
    student_id: studentId,
    salt,
    password_hash: hashPassword(salt, input.password),
    created_at: new Date().toISOString()
  };
  accounts.push(account);
  writeAccounts(accounts);
  saveLocalSession(account.id);
  clearPermissiveSession();
  return toPublicAccount(account);
}

/**
 * Permissive email-shape check for the transient sign-in path: a
 * non-empty local part before '@' and a non-empty domain after it.
 * This is deliberately looser than isValidEmail — it only rejects
 * shapes that have no local part, no domain, or no '@' at all.
 * @param {string} email already sanitized + lower-cased
 * @returns {boolean}
 */
function isPermissiveEmailShape(email) {
  const at = email.indexOf('@');
  if (at < 0) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  return local.length > 0 && domain.length > 0;
}

/**
 * @param {string} localPart
 * @returns {string}
 */
function sanitizeIdPart(localPart) {
  const clean = localPart
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'user';
}

/**
 * Sign in with a local account (demo mode only).
 *
 * Registered account: the stored password hash is checked exactly as
 * before, and the account only signs in under its own role — asking
 * for the other role is rejected with a pointer to the right tab.
 *
 * No registered account for the email: permissive path — any email
 * shaped `something@something` and any password signs in as a
 * transient identity for this visit only. Nothing is persisted except
 * the transient session (no account row, no password, no credential).
 * A permissive parent sign-in needs the chosen child id.
 * @param {string} email
 * @param {string} password
 * @param {'student' | 'parent' | 'teacher'} [role]
 * @param {string | null} [studentId] linked child id for a permissive parent sign-in
 * @returns {LocalAccount}
 */
export function signInLocal(email, password, role = 'student', studentId = null) {
  const cleanEmail = sanitizeText(email, 254).toLowerCase();
  const requestedRole = role === 'parent' ? 'parent' : role === 'teacher' ? 'teacher' : 'student';
  const account = readAccounts().find((a) => a.email.toLowerCase() === cleanEmail);
  if (account) {
    if (hashPassword(account.salt, password) !== account.password_hash) {
      throw new Error('Wrong email or password.');
    }
    const storedRole = account.role === 'parent' ? 'parent' : 'student';
    if (storedRole !== requestedRole) {
      throw new Error(`This account is a ${storedRole} account. Use the ${storedRole} tab.`);
    }
    saveLocalSession(account.id);
    clearPermissiveSession();
    return toPublicAccount(account);
  }
  // Permissive path: no registered account for this email.
  if (requestedRole === 'teacher') {
    throw new Error('Teacher accounts are granted by a school admin.');
  }
  if (!isPermissiveEmailShape(cleanEmail)) {
    throw new Error('Enter a valid email address with @');
  }
  const linkedChild =
    requestedRole === 'parent'
      ? requireLinkedChild(studentId)
      : teacherAssignedStudentId(cleanEmail, requestedRole);
  const localPart = cleanEmail.slice(0, cleanEmail.indexOf('@'));
  /** @type {LocalAccount} */
  const transient = {
    id: `permissive-${requestedRole}-${sanitizeIdPart(localPart)}`,
    email: cleanEmail,
    display_name: localPart,
    role: requestedRole,
    studentId: linkedChild,
    student_id: linkedChild,
    created_at: new Date().toISOString()
  };
  savePermissiveSession(transient);
  saveLocalSession(transient.id);
  return transient;
}

/** @param {string} accountId */
export function saveLocalSession(accountId) {
  try {
    localStorage.setItem(SESSION_KEY, accountId);
  } catch {
    // Session just won't survive a refresh.
  }
}

export function clearLocalSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
  clearPermissiveSession();
}

/** @param {LocalAccount} account */
export function savePermissiveSession(account) {
  try {
    localStorage.setItem(PERMISSIVE_SESSION_KEY, JSON.stringify(account));
  } catch {
    // Session just won't survive a refresh.
  }
}

export function clearPermissiveSession() {
  try {
    localStorage.removeItem(PERMISSIVE_SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** @returns {LocalAccount | null} */
export function getLocalSession() {
  try {
    const accountId = localStorage.getItem(SESSION_KEY);
    if (!accountId) return null;
    const account = readAccounts().find((a) => a.id === accountId);
    if (account) return toPublicAccount(account);
    if (!accountId.startsWith('permissive-')) return null;
    const raw = localStorage.getItem(PERMISSIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      parsed.id !== accountId ||
      typeof parsed.email !== 'string' ||
      (parsed.role !== 'student' && parsed.role !== 'parent')
    ) {
      return null;
    }
    const studentId =
      typeof parsed.student_id === 'string' && parsed.student_id !== ''
        ? parsed.student_id
        : typeof parsed.studentId === 'string' && parsed.studentId !== ''
          ? parsed.studentId
          : null;
    return {
      id: parsed.id,
      email: parsed.email,
      display_name: typeof parsed.display_name === 'string' ? parsed.display_name : parsed.email,
      role: parsed.role,
      studentId,
      student_id: studentId,
      created_at: typeof parsed.created_at === 'string' ? parsed.created_at : ''
    };
  } catch {
    return null;
  }
}

/**
 * @file Local accounts for Elite Force (demo mode only).
 *
 * Lets anyone create an account with their own email (their Gmail) and
 * a password they choose — no Supabase project needed. Accounts live
 * in this browser's localStorage and are always students, never
 * teachers. Passwords are never stored in plain text: each account
 * keeps a random salt and a SHA-256(salt + ':' + password) hash.
 *
 * When Supabase is configured, this file is not used — real accounts
 * come from Supabase Auth instead (see services/auth.js).
 */
import { sha256 } from './audit.js';
import { isValidEmail, sanitizeText, validatePassword } from './auth.js';

const ACCOUNTS_KEY = 'elite-force-local-accounts';
const SESSION_KEY = 'elite-force-local-session';

/**
 * @typedef {Object} LocalAccount
 * @property {string} id
 * @property {string} email
 * @property {string} display_name
 * @property {'student'} role
 * @property {string} created_at
 */

/**
 * @typedef {Object} StoredLocalAccount
 * @property {string} id
 * @property {string} email
 * @property {string} display_name
 * @property {'student'} role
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
  return {
    id: account.id,
    email: account.email,
    display_name: account.display_name,
    role: 'student',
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
 * Create a local account with the user's own email and chosen password.
 * @param {{ email: string, password: string, displayName?: string }} input
 * @returns {LocalAccount}
 */
export function createLocalAccount(input) {
  const email = sanitizeText(input.email, 254).toLowerCase();
  if (!isValidEmail(email)) throw new Error('Enter a valid email address.');
  const passwordCheck = validatePassword(input.password);
  if (!passwordCheck.ok) throw new Error(passwordCheck.message);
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
    role: 'student',
    salt,
    password_hash: hashPassword(salt, input.password),
    created_at: new Date().toISOString()
  };
  accounts.push(account);
  writeAccounts(accounts);
  saveLocalSession(account.id);
  return toPublicAccount(account);
}

/**
 * Sign in with a local account.
 * @param {string} email
 * @param {string} password
 * @returns {LocalAccount}
 */
export function signInLocal(email, password) {
  const cleanEmail = sanitizeText(email, 254).toLowerCase();
  const account = readAccounts().find((a) => a.email.toLowerCase() === cleanEmail);
  if (!account || hashPassword(account.salt, password) !== account.password_hash) {
    throw new Error('Wrong email or password.');
  }
  saveLocalSession(account.id);
  return toPublicAccount(account);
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
}

/** @returns {LocalAccount | null} */
export function getLocalSession() {
  try {
    const accountId = localStorage.getItem(SESSION_KEY);
    if (!accountId) return null;
    const account = readAccounts().find((a) => a.id === accountId);
    return account ? toPublicAccount(account) : null;
  } catch {
    return null;
  }
}

/**
 * @file Auth context for Elite Force (Phase 1).
 *
 * Separate from AppContext on purpose: AppContext owns the mistake log,
 * this one owns the signed-in user and their profile row. In demo mode
 * (no Supabase config) there is no Supabase session — instead the demo
 * login (`123456789` / `0000`, student), the demo teacher preview
 * (`teacher` / `0000`) or the demo parent preview (`parent` / `0000`,
 * linked to Aarav Sharma, S01), or a local account signs you in for
 * this visit only. No session is restored on load: the login gate
 * always shows first, and you enter by signing in again.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  getProfile,
  getSession,
  onAuthStateChange,
  signIn as authSignIn,
  signOut as authSignOut,
  signUp as authSignUp
} from '../services/auth.js';
import {
  clearDemoSession,
  demoParentProfile,
  demoParentUser,
  demoProfile,
  demoTeacherProfile,
  demoTeacherUser,
  demoUser,
  saveDemoSession,
  validateDemoLogin
} from '../services/demoAuth.js';
import {
  clearLocalSession,
  clearPermissiveSession,
  createLocalAccount,
  signInLocal as localSignIn
} from '../services/localAccounts.js';
import { isConfigured } from '../services/supabase.js';

/**
 * @typedef {Object} AuthContextValue
 * @property {import('../services/auth.js').AuthUser | null} user
 * @property {import('../services/auth.js').Profile | null} profile
 * @property {'teacher' | 'student' | 'parent' | null} role
 * @property {boolean} isTeacher
 * @property {boolean} isStudent
 * @property {boolean} isParent
 * @property {boolean} loading
 * @property {string | null} error
 * @property {boolean} configured
 * @property {(input: import('../services/auth.js').SignUpInput) => Promise<import('../services/auth.js').AuthResult>} signUp
 * @property {(email: string, password: string) => Promise<import('../services/auth.js').AuthResult>} signIn
 * @property {(username: string, password: string) => Promise<import('../services/auth.js').AuthResult>} signInDemo
 * @property {(input: { email: string, password: string, displayName?: string, role?: 'student' | 'parent', studentId?: string | null }) => Promise<import('../services/auth.js').AuthResult>} signUpLocal
 * @property {(email: string, password: string, role?: 'student' | 'parent', studentId?: string | null) => Promise<import('../services/auth.js').AuthResult>} signInLocal
 * @property {() => Promise<void>} signOut
 */

const AuthContext = /** @type {import('react').Context<AuthContextValue | null>} */ (
  createContext(null)
);

export function AuthProvider({ children }) {
  const [configured] = useState(() => isConfigured());
  const [user, setUser] = useState(
    /** @type {import('../services/auth.js').AuthUser | null} */ (null)
  );
  const [profile, setProfile] = useState(
    /** @type {import('../services/auth.js').Profile | null} */ (null)
  );
  const [loading, setLoading] = useState(() => isConfigured());
  const [error, setError] = useState(/** @type {string | null} */ (null));

  // Demo mode: no session is restored on load — the login gate always
  // shows first, and you only enter when you sign in (local account
  // or demo login). A saved session from an earlier visit is never
  // used to skip the gate. (Connected mode still restores the
  // Supabase session below.)

  useEffect(() => {
    if (!configured) return undefined;
    let cancelled = false;
    let unsubscribe = () => {};
    async function init() {
      try {
        const sessionUser = await getSession();
        if (cancelled) return;
        setUser(sessionUser);
        if (sessionUser) setProfile(await getProfile(sessionUser.id));
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load the session.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    onAuthStateChange(async (nextUser) => {
      if (cancelled) return;
      setUser(nextUser);
      setProfile(nextUser ? await getProfile(nextUser.id).catch(() => null) : null);
    }).then((unsub) => {
      unsubscribe = unsub;
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [configured]);

  const signUp = useCallback(
    /** @param {import('../services/auth.js').SignUpInput} input */
    async (input) => {
      setError(null);
      try {
        const result = await authSignUp(input);
        if (result.user) {
          setUser(result.user);
          setProfile(await getProfile(result.user.id));
        }
        return result;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Sign-up failed.');
        throw err;
      }
    },
    []
  );

  const signIn = useCallback(async (email, password) => {
    setError(null);
    try {
      const result = await authSignIn(email, password);
      if (result.user) {
        setUser(result.user);
        setProfile(await getProfile(result.user.id));
      }
      return result;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      throw err;
    }
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    try {
      if (user?.id === 'demo-user' || user?.id === 'demo-teacher' || user?.id === 'demo-parent') {
        clearDemoSession();
        setUser(null);
        setProfile(null);
        return;
      }
      if (!configured && (user?.id?.startsWith('local-') || user?.id?.startsWith('permissive-'))) {
        clearLocalSession();
        clearPermissiveSession();
        setUser(null);
        setProfile(null);
        return;
      }
      await authSignOut();
      setUser(null);
      setProfile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-out failed.');
      throw err;
    }
  }, [user, configured]);

  /** Apply a local (demo-mode) account as the signed-in user. */
  const applyLocalAccount = useCallback((account) => {
    setUser({ id: account.id, email: account.email });
    setProfile({
      id: account.id,
      email: account.email,
      display_name: account.display_name,
      role: account.role ?? 'student',
      student_id: account.student_id ?? account.studentId ?? null
    });
    return { user: { id: account.id, email: account.email }, needsConfirmation: false };
  }, []);

  /**
   * Create a local account with the user's own email and chosen
   * password (demo mode only). Student or parent — never a teacher
   * (teacher accounts are granted by a school admin). A parent
   * account must name the child it is linked to.
   * @param {{ email: string, password: string, displayName?: string, role?: 'student' | 'parent', studentId?: string | null }} input
   * @returns {Promise<import('../services/auth.js').AuthResult>}
   */
  const signUpLocal = useCallback(
    async (input) => {
      setError(null);
      try {
        return applyLocalAccount(createLocalAccount(input));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not create the account.');
        throw err;
      }
    },
    [applyLocalAccount]
  );

  /**
   * Sign in with a local account (demo mode only). Registered accounts
   * check their stored password; an unregistered Gmail signs in
   * permissively as a transient identity for this visit (see
   * services/localAccounts.js). A parent sign-in needs the linked
   * child id.
   * @param {string} email
   * @param {string} password
   * @param {'student' | 'parent'} [role]
   * @param {string | null} [studentId]
   * @returns {Promise<import('../services/auth.js').AuthResult>}
   */
  const signInLocal = useCallback(
    /**
     * @param {string} email
     * @param {string} password
     * @param {'student' | 'parent'} [role]
     * @param {string | null} [studentId]
     */
    async (email, password, role = 'student', studentId = null) => {
      setError(null);
      try {
        return applyLocalAccount(localSignIn(email, password, role, studentId));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Sign-in failed.');
        throw err;
      }
    },
    [applyLocalAccount]
  );

  /**
   * Demo login (no Supabase needed). Student, demo-teacher preview or
   * demo-parent preview, depending on the credentials. Never a real
   * teacher account.
   * @param {string} username
   * @param {string} password
   * @returns {Promise<import('../services/auth.js').AuthResult>}
   */
  const signInDemo = useCallback(async (username, password) => {
    setError(null);
    const check = validateDemoLogin(username, password);
    if (!check.ok || !check.role) throw new Error(check.message);
    const nextUser =
      check.role === 'teacher'
        ? demoTeacherUser()
        : check.role === 'parent'
          ? demoParentUser()
          : demoUser();
    saveDemoSession(check.role);
    setUser(nextUser);
    setProfile(
      check.role === 'teacher'
        ? demoTeacherProfile()
        : check.role === 'parent'
          ? demoParentProfile()
          : demoProfile()
    );
    return { user: nextUser, needsConfirmation: false };
  }, []);

  const value = useMemo(
    () => ({
      user,
      profile,
      role: profile ? profile.role : null,
      isTeacher: profile?.role === 'teacher',
      isStudent: profile?.role === 'student',
      isParent: profile?.role === 'parent',
      loading,
      error,
      configured,
      signUp,
      signIn,
      signOut,
      signInDemo,
      signUpLocal,
      signInLocal
    }),
    [
      user,
      profile,
      loading,
      error,
      configured,
      signUp,
      signIn,
      signOut,
      signInDemo,
      signUpLocal,
      signInLocal
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/**
 * Render `children` only when the signed-in user has `role`.
 * For future teacher pages (Phase 3) — no teacher page exists yet.
 * @param {Object} props
 * @param {'teacher' | 'student' | 'parent'} props.role
 * @param {import('react').ReactNode} props.children
 * @param {import('react').ReactNode} [props.fallback]
 */
export function RequireRole({ role, children, fallback = null }) {
  const { profile, loading, user } = useAuth();
  if (loading) return null;
  if (!user || profile?.role !== role) return fallback;
  return children;
}

/**
 * @file Auth context for Elite Force (Phase 1).
 *
 * Separate from AppContext on purpose: AppContext owns the mistake log,
 * this one owns the signed-in user and their profile row. In demo mode
 * (no Supabase config) there is no Supabase session — instead the demo
 * login (`123456789` / `0000`, student only) creates a local session
 * that survives refresh via localStorage.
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
  demoProfile,
  demoTeacherProfile,
  demoTeacherUser,
  demoUser,
  getDemoSession,
  saveDemoSession,
  validateDemoLogin
} from '../services/demoAuth.js';
import {
  clearLocalSession,
  createLocalAccount,
  getLocalSession,
  signInLocal as localSignIn
} from '../services/localAccounts.js';
import { isConfigured } from '../services/supabase.js';

/**
 * @typedef {Object} AuthContextValue
 * @property {import('../services/auth.js').AuthUser | null} user
 * @property {import('../services/auth.js').Profile | null} profile
 * @property {'teacher' | 'student' | null} role
 * @property {boolean} isTeacher
 * @property {boolean} isStudent
 * @property {boolean} loading
 * @property {string | null} error
 * @property {boolean} configured
 * @property {(input: import('../services/auth.js').SignUpInput) => Promise<import('../services/auth.js').AuthResult>} signUp
 * @property {(email: string, password: string) => Promise<import('../services/auth.js').AuthResult>} signIn
 * @property {(username: string, password: string) => Promise<import('../services/auth.js').AuthResult>} signInDemo
 * @property {(input: { email: string, password: string, displayName?: string }) => Promise<import('../services/auth.js').AuthResult>} signUpLocal
 * @property {(email: string, password: string) => Promise<import('../services/auth.js').AuthResult>} signInLocal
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

  // Demo mode: restore the signed-in session across refreshes. The
  // demo login wins if it was used; otherwise the local account
  // session (own Gmail + chosen password) is restored. There is no
  // Supabase session to load here.
  useEffect(() => {
    if (configured) return;
    const demoRole = getDemoSession();
    if (demoRole === 'teacher') {
      setUser(demoTeacherUser());
      setProfile(demoTeacherProfile());
      return;
    }
    if (demoRole === 'student') {
      setUser(demoUser());
      setProfile(demoProfile());
      return;
    }
    const local = getLocalSession();
    if (local) {
      setUser({ id: local.id, email: local.email });
      setProfile({
        id: local.id,
        email: local.email,
        display_name: local.display_name,
        role: 'student',
        student_id: null
      });
    }
  }, [configured]);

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
      if (user?.id === 'demo-user' || user?.id === 'demo-teacher') {
        clearDemoSession();
        setUser(null);
        setProfile(null);
        return;
      }
      if (!configured && user?.id?.startsWith('local-')) {
        clearLocalSession();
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
      role: 'student',
      student_id: null
    });
    return { user: { id: account.id, email: account.email }, needsConfirmation: false };
  }, []);

  /**
   * Create a local account with the user's own email and chosen
   * password (demo mode only). Always a student, never a teacher.
   * @param {{ email: string, password: string, displayName?: string }} input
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
   * Sign in with a local account (demo mode only).
   * @param {string} email
   * @param {string} password
   * @returns {Promise<import('../services/auth.js').AuthResult>}
   */
  const signInLocal = useCallback(
    async (email, password) => {
      setError(null);
      try {
        return applyLocalAccount(localSignIn(email, password));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Sign-in failed.');
        throw err;
      }
    },
    [applyLocalAccount]
  );

  /**
   * Demo login (no Supabase needed). Student or demo-teacher preview,
   * depending on the credentials. Never a real teacher account.
   * @param {string} username
   * @param {string} password
   * @returns {Promise<import('../services/auth.js').AuthResult>}
   */
  const signInDemo = useCallback(async (username, password) => {
    setError(null);
    const check = validateDemoLogin(username, password);
    if (!check.ok || !check.role) throw new Error(check.message);
    const nextUser = check.role === 'teacher' ? demoTeacherUser() : demoUser();
    saveDemoSession(check.role);
    setUser(nextUser);
    setProfile(check.role === 'teacher' ? demoTeacherProfile() : demoProfile());
    return { user: nextUser, needsConfirmation: false };
  }, []);

  const value = useMemo(
    () => ({
      user,
      profile,
      role: profile ? profile.role : null,
      isTeacher: profile?.role === 'teacher',
      isStudent: profile?.role === 'student',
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
 * @param {'teacher' | 'student'} props.role
 * @param {import('react').ReactNode} props.children
 * @param {import('react').ReactNode} [props.fallback]
 */
export function RequireRole({ role, children, fallback = null }) {
  const { profile, loading, user } = useAuth();
  if (loading) return null;
  if (!user || profile?.role !== role) return fallback;
  return children;
}

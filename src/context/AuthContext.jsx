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
  demoUser,
  hasDemoSession,
  saveDemoSession,
  validateDemoLogin
} from '../services/demoAuth.js';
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

  // Demo mode: restore the demo login across refreshes. There is no
  // Supabase session to load, so the saved demo session is the session.
  useEffect(() => {
    if (configured) return;
    if (hasDemoSession()) {
      setUser(demoUser());
      setProfile(demoProfile());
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
      if (user?.id === 'demo-user') {
        clearDemoSession();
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
  }, [user]);

  /**
   * Demo login (no Supabase needed). Always a student, never a teacher.
   * @param {string} username
   * @param {string} password
   * @returns {Promise<import('../services/auth.js').AuthResult>}
   */
  const signInDemo = useCallback(async (username, password) => {
    setError(null);
    const check = validateDemoLogin(username, password);
    if (!check.ok) throw new Error(check.message);
    const nextUser = demoUser();
    saveDemoSession();
    setUser(nextUser);
    setProfile(demoProfile());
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
      signInDemo
    }),
    [user, profile, loading, error, configured, signUp, signIn, signOut, signInDemo]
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

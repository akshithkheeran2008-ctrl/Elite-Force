/**
 * @file Login gate for Elite Force.
 *
 * Nothing inside the portal renders until you are signed in: the gate
 * shows a full-page sign-in screen at entry instead of the app shell.
 * It reuses AuthPanel, so the form is the same one as in the sidebar —
 * Supabase email + password when configured, local accounts (your own
 * Gmail + a password you choose) plus the demo login in demo mode.
 * The gate always shows on a fresh load: no session is restored in
 * demo mode, so you sign in on every visit.
 */
import { Trophy } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import AuthPanel from './AuthPanel.jsx';
import { SkipLink } from './ui.jsx';

/**
 * @param {Object} props
 * @param {import('react').ReactNode} props.children
 */
export default function LoginGate({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="app-bg flex min-h-screen items-center justify-center px-4">
        <p className="text-sm text-mist/85">Checking your session…</p>
      </div>
    );
  }

  if (user) return children;

  return (
    <div className="app-bg flex min-h-screen items-center justify-center px-4 py-10">
      <SkipLink />
      <main id="main-content" tabIndex={-1} className="w-full max-w-md">
        <div className="mb-5 flex flex-col items-center text-center">
          <span className="logo-glow-sm flex h-14 w-14 items-center justify-center rounded-2xl bg-neon-orange/10 ring-1 ring-neon-orange/40">
            <Trophy className="h-7 w-7 text-neon-orange" aria-hidden="true" />
          </span>
          <h1 className="mt-3 font-display text-2xl font-bold text-paper">Elite Force</h1>
          <p className="text-sm text-mist/85">Learning from failure — sign in to continue.</p>
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-mist/85">
            Mistake analytics for Class 10. Classify every lost mark, find the repeating error, fix
            the top one first.
          </p>
        </div>
        <AuthPanel />
        <p className="mt-4 text-center font-mono text-xs text-mist/85">
          ELITE FORCE · MISTAKE ANALYTICS · SHA-256 AUDIT CHAIN
        </p>
      </main>
    </div>
  );
}

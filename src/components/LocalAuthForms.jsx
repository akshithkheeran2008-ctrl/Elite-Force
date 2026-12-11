/**
 * @file Local account forms (demo mode only).
 *
 * Sign in with your own email (your Gmail) and the password you chose,
 * or create an account with them. Accounts live in this browser only
 * and are always students. The one-click demo login is kept as a fast
 * way to try the app. When Supabase is configured, AuthPanel renders
 * the Supabase form instead of this one.
 */
import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import {
  DEMO_PASSWORD,
  DEMO_TEACHER_PASSWORD,
  DEMO_TEACHER_USERNAME,
  DEMO_USERNAME
} from '../services/demoAuth.js';

const INPUT = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-slate-100 outline-none';
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-slate-400';

export default function LocalAuthForms() {
  const { signInLocal, signUpLocal, signInDemo } = useAuth();
  const [tab, setTab] = useState(/** @type {'signin' | 'signup'} */ ('signin'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoUsername, setDemoUsername] = useState('');
  const [demoPassword, setDemoPassword] = useState('');
  const [demoError, setDemoError] = useState('');

  function switchTab(next) {
    setTab(next);
    setFormError('');
    setNotice('');
  }

  async function submit(e) {
    e.preventDefault();
    setFormError('');
    setNotice('');
    if (tab === 'signup' && password !== confirmPassword) {
      setFormError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      if (tab === 'signup') {
        await signUpLocal({ email, password, displayName });
        setNotice('Account created — you are signed in.');
      } else {
        await signInLocal(email, password);
      }
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not sign you in.');
    } finally {
      setBusy(false);
    }
  }

  async function submitDemo(e) {
    e.preventDefault();
    setDemoError('');
    setBusy(true);
    try {
      await signInDemo(demoUsername, demoPassword);
      setDemoPassword('');
    } catch (err) {
      setDemoError(err instanceof Error ? err.message : 'Could not sign you in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-slate-400">
        Sign in with your own Gmail and the password you choose — or create an account. No Supabase
        project needed; accounts live in this browser only.
      </p>
      <div className="flex gap-2" role="tablist" aria-label="Account">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'signin'}
          className={`btn flex-1 ${tab === 'signin' ? 'btn-cyan' : 'btn-outline'}`}
          onClick={() => switchTab('signin')}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'signup'}
          className={`btn flex-1 ${tab === 'signup' ? 'btn-cyan' : 'btn-outline'}`}
          onClick={() => switchTab('signup')}
        >
          Create account
        </button>
      </div>
      <form onSubmit={submit} className="space-y-3">
        <label className={LABEL}>
          Gmail
          <input
            className={INPUT}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
            placeholder="you@gmail.com"
            autoComplete="email"
            required
          />
        </label>
        {tab === 'signup' ? (
          <label className={LABEL}>
            Your name
            <input
              className={INPUT}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={busy}
              placeholder="e.g. Aarav"
              autoComplete="name"
            />
          </label>
        ) : null}
        <label className={LABEL}>
          Password
          <input
            className={INPUT}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
            placeholder={tab === 'signup' ? 'At least 8 characters' : 'Your password'}
            autoComplete={tab === 'signup' ? 'new-password' : 'current-password'}
            required
          />
        </label>
        {tab === 'signup' ? (
          <label className={LABEL}>
            Confirm password
            <input
              className={INPUT}
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={busy}
              placeholder="Type it again"
              autoComplete="new-password"
              required
            />
          </label>
        ) : null}
        <button type="submit" className="btn btn-cyan w-full" disabled={busy}>
          {busy ? 'Please wait…' : tab === 'signup' ? 'Create my account' : 'Sign in with my Gmail'}
        </button>
        {formError ? <p className="text-sm text-rose-300">{formError}</p> : null}
        {notice ? <p className="text-sm text-emerald-300">{notice}</p> : null}
      </form>
      <div className="space-y-3 border-t border-white/10 pt-3">
        <p className="text-xs leading-relaxed text-slate-400">
          Or enter with the demo login — type the username and password, then press Sign in.
        </p>
        <form onSubmit={submitDemo} className="space-y-3">
          <label className={LABEL}>
            Demo username
            <input
              className={INPUT}
              value={demoUsername}
              onChange={(e) => setDemoUsername(e.target.value)}
              disabled={busy}
              placeholder={DEMO_USERNAME}
              autoComplete="username"
              required
            />
          </label>
          <label className={LABEL}>
            Demo password
            <input
              className={INPUT}
              type="password"
              value={demoPassword}
              onChange={(e) => setDemoPassword(e.target.value)}
              disabled={busy}
              placeholder={DEMO_PASSWORD}
              autoComplete="current-password"
              required
            />
          </label>
          <button type="submit" className="btn btn-outline w-full" disabled={busy}>
            {busy ? 'Please wait…' : 'Sign in (demo)'}
          </button>
          {demoError ? <p className="text-sm text-rose-300">{demoError}</p> : null}
        </form>
        <p className="text-center text-xs text-slate-400">
          Demo student — username <span className="text-slate-200">{DEMO_USERNAME}</span>, password{' '}
          <span className="text-slate-200">{DEMO_PASSWORD}</span>. Demo teacher — username{' '}
          <span className="text-slate-200">{DEMO_TEACHER_USERNAME}</span>, password{' '}
          <span className="text-slate-200">{DEMO_TEACHER_PASSWORD}</span>.
        </p>
      </div>
    </div>
  );
}

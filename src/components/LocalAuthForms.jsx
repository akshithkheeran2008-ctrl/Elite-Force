/**
 * @file Local account forms (demo mode only).
 *
 * Three role tabs — Student, Parent, Teacher — each with its own way in:
 * - Student: sign in with your own Gmail (any Gmail + any password signs
 *   in for this visit when there is no registered account for it; a
 *   registered account still checks its password), create a student
 *   account, or the demo student login.
 * - Parent: the same Gmail sign-in / create-account flow, but a parent
 *   account is linked to one child (picked from the demo class), plus
 *   the demo parent login.
 * - Teacher: demo teacher login only. Teacher accounts are granted by
 *   a school admin — there is no teacher sign-up here.
 * Accounts live in this browser only. When Supabase is configured,
 * AuthPanel renders the Supabase form instead of this one.
 */
import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { STUDENTS } from '../data/index.js';
import {
  DEMO_PARENT_PASSWORD,
  DEMO_PARENT_USERNAME,
  DEMO_PASSWORD,
  DEMO_TEACHER_PASSWORD,
  DEMO_TEACHER_USERNAME,
  DEMO_USERNAME
} from '../services/demoAuth.js';

const INPUT = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-[#211922] outline-none';
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]';

/** @type {Record<'student' | 'teacher' | 'parent', { username: string, password: string, label: string }>} */
const DEMO_CREDS = {
  student: { username: DEMO_USERNAME, password: DEMO_PASSWORD, label: 'Demo student' },
  teacher: {
    username: DEMO_TEACHER_USERNAME,
    password: DEMO_TEACHER_PASSWORD,
    label: 'Demo teacher'
  },
  parent: { username: DEMO_PARENT_USERNAME, password: DEMO_PARENT_PASSWORD, label: 'Demo parent' }
};

export default function LocalAuthForms() {
  const { signInLocal, signUpLocal, signInDemo } = useAuth();
  const [roleTab, setRoleTab] = useState(
    /** @type {'student' | 'teacher' | 'parent'} */ ('student')
  );
  const [tab, setTab] = useState(/** @type {'signin' | 'signup'} */ ('signin'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [linkedChild, setLinkedChild] = useState('S01');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoUsername, setDemoUsername] = useState('');
  const [demoPassword, setDemoPassword] = useState('');
  const [demoError, setDemoError] = useState('');

  function switchRoleTab(next) {
    setRoleTab(next);
    setFormError('');
    setNotice('');
    setDemoError('');
  }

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
        await signUpLocal({
          email,
          password,
          displayName,
          // The email form only renders on the student/parent tabs —
          // the teacher tab has no email form — so this is never 'teacher'.
          role: roleTab === 'parent' ? 'parent' : 'student',
          studentId: roleTab === 'parent' ? linkedChild : null
        });
        setNotice('Account created — you are signed in.');
      } else {
        await signInLocal(
          email,
          password,
          roleTab === 'parent' ? 'parent' : 'student',
          roleTab === 'parent' ? linkedChild : null
        );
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

  const demoCreds = DEMO_CREDS[roleTab];

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-[rgba(33,25,34,0.6)]">
        Sign in with your own Gmail and the password you choose — or create an account. No Supabase
        project needed; accounts live in this browser only.
      </p>
      <div className="flex gap-2" role="tablist" aria-label="Role">
        <button
          type="button"
          role="tab"
          aria-selected={roleTab === 'student'}
          className={`btn flex-1 ${roleTab === 'student' ? 'btn-cyan' : 'btn-outline'}`}
          onClick={() => switchRoleTab('student')}
        >
          Student
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={roleTab === 'parent'}
          className={`btn flex-1 ${roleTab === 'parent' ? 'btn-cyan' : 'btn-outline'}`}
          onClick={() => switchRoleTab('parent')}
        >
          Parent
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={roleTab === 'teacher'}
          className={`btn flex-1 ${roleTab === 'teacher' ? 'btn-cyan' : 'btn-outline'}`}
          onClick={() => switchRoleTab('teacher')}
        >
          Teacher
        </button>
      </div>

      {roleTab === 'teacher' ? (
        <p className="text-xs leading-relaxed text-[rgba(33,25,34,0.6)]">
          Teacher accounts are granted by a school admin — there is no teacher sign-up here. Try the
          demo teacher login below.
        </p>
      ) : (
        <>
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
              {/* type="text" on purpose: a native type="email" input
                  swallows malformed addresses in the browser before the
                  form ever submits, so the app's own "Enter a valid
                  email address with @" error could never be shown. */}
              <input
                className={INPUT}
                type="text"
                inputMode="email"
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
            {roleTab === 'parent' ? (
              <label className={LABEL}>
                Linked child
                <select
                  className={INPUT}
                  value={linkedChild}
                  onChange={(e) => setLinkedChild(e.target.value)}
                  disabled={busy}
                >
                  {STUDENTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.id})
                    </option>
                  ))}
                </select>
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
              {busy
                ? 'Please wait…'
                : tab === 'signup'
                  ? 'Create my account'
                  : 'Sign in with my Gmail'}
            </button>
            {formError ? <p className="text-sm text-[#B42318]">{formError}</p> : null}
            {notice ? <p className="text-sm text-[#211922]">{notice}</p> : null}
          </form>
        </>
      )}

      <div className="space-y-3 border-t border-[#EFEFEF] pt-3">
        <p className="text-xs leading-relaxed text-[rgba(33,25,34,0.6)]">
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
              placeholder={demoCreds.username}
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
              placeholder={demoCreds.password}
              autoComplete="current-password"
              required
            />
          </label>
          <button type="submit" className="btn btn-cyan w-full" disabled={busy}>
            {busy ? 'Please wait…' : 'Sign in (demo)'}
          </button>
          {demoError ? <p className="text-sm text-[#B42318]">{demoError}</p> : null}
        </form>
        <p className="text-center text-xs text-[rgba(33,25,34,0.6)]">
          Demo student — username <span className="text-[#211922]">{DEMO_USERNAME}</span>, password{' '}
          <span className="text-[#211922]">{DEMO_PASSWORD}</span>. Demo teacher — username{' '}
          <span className="text-[#211922]">{DEMO_TEACHER_USERNAME}</span>, password{' '}
          <span className="text-[#211922]">{DEMO_TEACHER_PASSWORD}</span>. Demo parent — username{' '}
          <span className="text-[#211922]">{DEMO_PARENT_USERNAME}</span>, password{' '}
          <span className="text-[#211922]">{DEMO_PARENT_PASSWORD}</span>.
        </p>
      </div>
    </div>
  );
}

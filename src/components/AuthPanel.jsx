/**
 * @file Account panel (Phase 1): sign in / sign up / sign out.
 *
 * Mounted in the App sidebar on every page. In demo mode (no Supabase
 * config) there is no account to sign into, so the form is disabled and
 * says so plainly. No teacher or student dashboard lives here — those
 * are Phase 3 / Phase 4.
 */
import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { isValidEmail, sanitizeText, validatePassword } from '../services/auth.js';
import { Panel } from './ui.jsx';

const INPUT = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-slate-100 outline-none';
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-slate-400';

/**
 * The sign-in / sign-up form. Disabled wholesale in demo mode.
 * @param {Object} props
 * @param {boolean} props.configured
 * @param {boolean} props.busy
 * @param {'signin' | 'signup'} props.mode
 * @param {string} props.email
 * @param {string} props.password
 * @param {string} props.displayName
 * @param {string} props.roleChoice
 * @param {string} props.formError
 * @param {string} props.notice
 * @param {string | null} props.error
 * @param {(value: string) => void} props.onEmail
 * @param {(value: string) => void} props.onPassword
 * @param {(value: string) => void} props.onDisplayName
 * @param {(value: string) => void} props.onRoleChoice
 * @param {(e: import('react').FormEvent) => void} props.onSubmit
 * @param {() => void} props.onToggleMode
 */
function AuthForm({
  configured,
  busy,
  mode,
  email,
  password,
  displayName,
  roleChoice,
  formError,
  notice,
  error,
  onEmail,
  onPassword,
  onDisplayName,
  onRoleChoice,
  onSubmit,
  onToggleMode
}) {
  const disabled = !configured || busy;
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {!configured ? (
        <p className="text-xs leading-relaxed text-slate-400">
          Sign-in needs a Supabase project — see SUPABASE_SETUP.md. Until then the app runs on demo
          data.
        </p>
      ) : null}
      <label className={LABEL}>
        Email
        <input
          className={INPUT}
          type="email"
          value={email}
          onChange={(e) => onEmail(e.target.value)}
          disabled={disabled}
          required
        />
      </label>
      <label className={LABEL}>
        Password
        <input
          className={INPUT}
          type="password"
          value={password}
          onChange={(e) => onPassword(e.target.value)}
          disabled={disabled}
          required
        />
      </label>
      {mode === 'signup' ? (
        <>
          <label className={LABEL}>
            Display name
            <input
              className={INPUT}
              value={displayName}
              onChange={(e) => onDisplayName(e.target.value)}
              disabled={disabled}
              placeholder="e.g. Ms Rao"
            />
          </label>
          <label className={LABEL}>
            I am a
            <select
              className={INPUT}
              value={roleChoice}
              onChange={(e) => onRoleChoice(e.target.value)}
              disabled={disabled}
            >
              <option value="teacher" className="bg-slate-900">
                Teacher
              </option>
              <option value="student" className="bg-slate-900">
                Student
              </option>
            </select>
          </label>
          <p className="text-xs text-slate-400">Password must be at least 8 characters long.</p>
        </>
      ) : null}
      <button type="submit" className="btn btn-cyan w-full" disabled={disabled}>
        {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
      </button>
      <button
        type="button"
        className="btn btn-outline w-full"
        disabled={disabled}
        onClick={onToggleMode}
      >
        {mode === 'signup' ? 'Back to sign in' : 'Create an account instead'}
      </button>
      {formError ? <p className="text-sm text-rose-300">{formError}</p> : null}
      {notice ? <p className="text-sm text-emerald-300">{notice}</p> : null}
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
    </form>
  );
}

export default function AuthPanel() {
  const { user, profile, role, loading, error, configured, signUp, signIn, signOut } = useAuth();
  const [mode, setMode] = useState(/** @type {'signin' | 'signup'} */ ('signin'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [roleChoice, setRoleChoice] = useState('teacher');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setFormError('');
    setNotice('');
    const cleanEmail = sanitizeText(email, 254);
    if (!isValidEmail(cleanEmail)) {
      setFormError('Enter a valid email address.');
      return;
    }
    const passwordCheck = validatePassword(password);
    if (!passwordCheck.ok) {
      setFormError(passwordCheck.message);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const result = await signUp({
          email: cleanEmail,
          password,
          displayName: sanitizeText(displayName, 80),
          role: roleChoice === 'student' ? 'student' : 'teacher'
        });
        if (result.needsConfirmation) {
          setNotice('Account created — check your email to confirm it, then sign in.');
        } else {
          setNotice('Account created — you are signed in.');
        }
      } else {
        await signIn(cleanEmail, password);
      }
      setPassword('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not sign you in.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setFormError('');
    setNotice('');
    setBusy(true);
    try {
      await signOut();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not sign you out.');
    } finally {
      setBusy(false);
    }
  }

  const badge = configured ? 'Connected to Supabase' : 'Demo mode';

  return (
    <Panel title="Account" className="mt-4">
      <p className="mb-3">
        <span className="inline-flex items-center rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-400/40">
          {badge}
        </span>
      </p>

      {loading ? (
        <p className="text-sm text-slate-400">Checking your session…</p>
      ) : user ? (
        <div className="space-y-3">
          <p className="text-sm text-slate-300">
            Signed in as <span className="font-medium text-white">{user.email}</span>
            {role ? (
              <>
                {' '}
                · <span className="capitalize text-slate-300">{role}</span>
              </>
            ) : null}
          </p>
          {profile?.display_name ? (
            <p className="text-xs text-slate-400">{profile.display_name}</p>
          ) : null}
          <button type="button" className="btn btn-outline" onClick={handleSignOut} disabled={busy}>
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
          {formError ? <p className="text-sm text-rose-300">{formError}</p> : null}
        </div>
      ) : (
        <AuthForm
          configured={configured}
          busy={busy}
          mode={mode}
          email={email}
          password={password}
          displayName={displayName}
          roleChoice={roleChoice}
          formError={formError}
          notice={notice}
          error={error}
          onEmail={setEmail}
          onPassword={setPassword}
          onDisplayName={setDisplayName}
          onRoleChoice={setRoleChoice}
          onSubmit={submit}
          onToggleMode={() => {
            setMode(mode === 'signup' ? 'signin' : 'signup');
            setFormError('');
            setNotice('');
          }}
        />
      )}
    </Panel>
  );
}

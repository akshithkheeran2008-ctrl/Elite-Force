import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext.jsx';
import LoginGate from '../src/components/LoginGate.jsx';
import {
  clearLocalSession,
  createLocalAccount,
  getLocalSession,
  signInLocal
} from '../src/services/localAccounts.js';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;
let latest = null;

function Probe() {
  latest = useAuth();
  return null;
}

function renderInto(node) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return container;
}

beforeEach(() => {
  localStorage.removeItem('elite-force-local-accounts');
  clearLocalSession();
  localStorage.removeItem('elite-force-demo-session');
  latest = null;
});

afterEach(() => {
  if (root) {
    act(() => root.unmount());
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
  localStorage.removeItem('elite-force-local-accounts');
  clearLocalSession();
  localStorage.removeItem('elite-force-demo-session');
});

describe('local accounts', () => {
  it('creates an account with your own Gmail and chosen password', () => {
    const account = createLocalAccount({
      email: 'aarav@gmail.com',
      password: 'my-secret-pass',
      displayName: 'Aarav'
    });
    expect(account.email).toBe('aarav@gmail.com');
    expect(account.role).toBe('student');
    expect(account.display_name).toBe('Aarav');
    expect(getLocalSession()?.email).toBe('aarav@gmail.com');
  });

  it('never stores the password in plain text', () => {
    createLocalAccount({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    const raw = localStorage.getItem('elite-force-local-accounts') || '';
    expect(raw).not.toContain('my-secret-pass');
    expect(raw).toContain('password_hash');
  });

  it('rejects a second account with the same Gmail', () => {
    createLocalAccount({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    expect(() =>
      createLocalAccount({ email: 'AARAV@gmail.com', password: 'another-pass' })
    ).toThrow('already exists');
  });

  it('rejects an invalid email and a short password', () => {
    expect(() => createLocalAccount({ email: 'not-an-email', password: 'long-enough' })).toThrow(
      'valid email'
    );
    expect(() => createLocalAccount({ email: 'a@gmail.com', password: 'short' })).toThrow('8');
  });

  it('signs in with the right password and rejects the wrong one', () => {
    createLocalAccount({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    clearLocalSession();
    expect(signInLocal('aarav@gmail.com', 'my-secret-pass').email).toBe('aarav@gmail.com');
    expect(() => signInLocal('aarav@gmail.com', 'wrong-pass')).toThrow('Wrong email or password');
    expect(() => signInLocal('nobody@gmail.com', 'my-secret-pass')).toThrow(
      'Wrong email or password'
    );
  });

  it('clears the session on sign-out', () => {
    createLocalAccount({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    expect(getLocalSession()).not.toBe(null);
    clearLocalSession();
    expect(getLocalSession()).toBe(null);
  });
});

describe('local accounts through AuthProvider', () => {
  it('signs up as a student and never as a teacher', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signUpLocal({
        email: 'aarav@gmail.com',
        password: 'my-secret-pass',
        displayName: 'Aarav'
      });
    });
    expect(latest.user?.email).toBe('aarav@gmail.com');
    expect(latest.role).toBe('student');
    expect(latest.isTeacher).toBe(false);
  });

  it('signs in again after signing out', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signUpLocal({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    });
    await act(async () => {
      await latest.signOut();
    });
    expect(latest.user).toBe(null);
    await act(async () => {
      await latest.signInLocal('aarav@gmail.com', 'my-secret-pass');
    });
    expect(latest.user?.email).toBe('aarav@gmail.com');
  });

  it('does NOT restore the local session on a fresh mount — the gate shows again', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signUpLocal({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    });
    expect(latest.user?.email).toBe('aarav@gmail.com');
    // Remount: a fresh load never restores the session — you sign in again.
    act(() => root.unmount());
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    expect(latest.user).toBe(null);
  });
});

describe('login gate', () => {
  it('shows the sign-in screen at entry and the app after signing in', async () => {
    renderInto(
      <AuthProvider>
        <LoginGate>
          <p>Inside the portal</p>
        </LoginGate>
        <Probe />
      </AuthProvider>
    );
    expect(container.textContent).toContain('sign in to continue');
    expect(container.textContent).not.toContain('Inside the portal');
    await act(async () => {
      await latest.signUpLocal({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    });
    expect(container.textContent).toContain('Inside the portal');
  });

  it('lets the demo login through the gate too', async () => {
    renderInto(
      <AuthProvider>
        <LoginGate>
          <p>Inside the portal</p>
        </LoginGate>
        <Probe />
      </AuthProvider>
    );
    expect(container.textContent).not.toContain('Inside the portal');
    await act(async () => {
      await latest.signInDemo('123456789', '0000');
    });
    expect(container.textContent).toContain('Inside the portal');
  });
});

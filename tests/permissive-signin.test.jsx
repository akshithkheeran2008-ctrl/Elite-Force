import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext.jsx';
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

function clearAll() {
  localStorage.removeItem('elite-force-local-accounts');
  localStorage.removeItem('elite-force-permissive-session');
  clearLocalSession();
  localStorage.removeItem('elite-force-demo-session');
}

beforeEach(() => {
  clearAll();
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
  clearAll();
});

describe('permissive Gmail sign-in', () => {
  it('any Gmail + any password signs in as a student', () => {
    const account = signInLocal('someone@gmail.com', 'whatever');
    expect(account.email).toBe('someone@gmail.com');
    expect(account.role).toBe('student');
    expect(account.display_name).toBe('someone');
    expect(account.student_id).toBe(null);
    expect(account.id).toBe('permissive-student-someone');
  });

  it('does not require an 8-character password on the permissive path', () => {
    expect(signInLocal('a@gmail.com', 'x').role).toBe('student');
    expect(signInLocal('b@gmail.com', '').role).toBe('student');
  });

  it('rejects an email with no @', () => {
    expect(() => signInLocal('notanemail', 'whatever')).toThrow(
      'Enter a valid email address with @'
    );
  });

  it('rejects a bare @', () => {
    expect(() => signInLocal('@', 'whatever')).toThrow('Enter a valid email address with @');
  });

  it('rejects @gmail.com (no local part)', () => {
    expect(() => signInLocal('@gmail.com', 'whatever')).toThrow(
      'Enter a valid email address with @'
    );
  });

  it('rejects name@ (no domain)', () => {
    expect(() => signInLocal('name@', 'whatever')).toThrow('Enter a valid email address with @');
  });

  it('a registered account with the wrong password is still rejected', () => {
    createLocalAccount({ email: 'aarav@gmail.com', password: 'my-secret-pass' });
    clearLocalSession();
    expect(() => signInLocal('aarav@gmail.com', 'wrong-pass')).toThrow(
      'Wrong email or password'
    );
  });

  it('a permissive parent signs in with a chosen child', () => {
    const account = signInLocal('mum@gmail.com', 'anything', 'parent', 'S03');
    expect(account.role).toBe('parent');
    expect(account.student_id).toBe('S03');
    expect(account.studentId).toBe('S03');
    expect(account.id).toBe('permissive-parent-mum');
  });

  it('a permissive parent sign-in with no linked child is rejected', () => {
    expect(() => signInLocal('mum@gmail.com', 'anything', 'parent')).toThrow(
      'Choose the child this parent account is linked to.'
    );
    expect(() => signInLocal('mum@gmail.com', 'anything', 'parent', 'S99')).toThrow(
      'Choose the child this parent account is linked to.'
    );
  });

  it('does not create a registered account — a second sign-in with a different password still works', () => {
    signInLocal('someone@gmail.com', 'first-password');
    const raw = localStorage.getItem('elite-force-local-accounts');
    expect(raw).toBe(null);
    const again = signInLocal('someone@gmail.com', 'a-completely-different-password');
    expect(again.email).toBe('someone@gmail.com');
    expect(again.role).toBe('student');
    expect(localStorage.getItem('elite-force-local-accounts')).toBe(null);
  });

  it('never stores a permissive password anywhere', () => {
    signInLocal('someone@gmail.com', 'super-secret-password');
    const permissive = localStorage.getItem('elite-force-permissive-session') || '';
    expect(permissive).not.toContain('super-secret-password');
    expect(permissive).not.toContain('password');
    expect(localStorage.getItem('elite-force-local-accounts') || '').not.toContain(
      'super-secret-password'
    );
  });

  it('the transient identity survives getLocalSession within the visit', () => {
    signInLocal('someone@gmail.com', 'whatever');
    const session = getLocalSession();
    expect(session?.email).toBe('someone@gmail.com');
    expect(session?.role).toBe('student');
    expect(session?.id).toBe('permissive-student-someone');
  });
});

describe('permissive sign-in through AuthProvider', () => {
  it('signs in as a student and clears the permissive session on sign-out', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInLocal('someone@gmail.com', 'whatever');
    });
    expect(latest.user?.email).toBe('someone@gmail.com');
    expect(latest.role).toBe('student');
    expect(latest.isStudent).toBe(true);
    expect(getLocalSession()?.email).toBe('someone@gmail.com');
    await act(async () => {
      await latest.signOut();
    });
    expect(latest.user).toBe(null);
    expect(getLocalSession()).toBe(null);
    expect(localStorage.getItem('elite-force-permissive-session')).toBe(null);
  });

  it('signs in as a parent linked to the chosen child', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInLocal('mum@gmail.com', 'anything', 'parent', 'S05');
    });
    expect(latest.role).toBe('parent');
    expect(latest.isParent).toBe(true);
    expect(latest.profile?.student_id).toBe('S05');
  });

  it('does NOT restore the permissive session on a fresh mount — the gate shows again', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInLocal('someone@gmail.com', 'whatever');
    });
    expect(latest.user?.email).toBe('someone@gmail.com');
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

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, beforeEach } from 'vitest';
import { AuthProvider, useAuth } from '../src/context/AuthContext.jsx';
import {
  clearDemoSession,
  demoProfile,
  demoUser,
  hasDemoSession,
  validateDemoLogin
} from '../src/services/demoAuth.js';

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
  clearDemoSession();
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
  clearDemoSession();
});

describe('demo login validation', () => {
  it('accepts username 123456789 with password 0000 as a student', () => {
    const result = validateDemoLogin('123456789', '0000');
    expect(result.ok).toBe(true);
    expect(result.role).toBe('student');
  });

  it('accepts username teacher with password 0000 as the demo teacher', () => {
    const result = validateDemoLogin('teacher', '0000');
    expect(result.ok).toBe(true);
    expect(result.role).toBe('teacher');
  });

  it('accepts username parent with password 0000 as the demo parent', () => {
    const result = validateDemoLogin('parent', '0000');
    expect(result.ok).toBe(true);
    expect(result.role).toBe('parent');
  });

  it('rejects a wrong parent password', () => {
    const result = validateDemoLogin('parent', '0001');
    expect(result.ok).toBe(false);
    expect(result.role).toBe(null);
    expect(result.message).toContain('Wrong username or password');
  });

  it('accepts a username with surrounding spaces', () => {
    expect(validateDemoLogin('  123456789  ', '0000').ok).toBe(true);
  });

  it('rejects a wrong password', () => {
    const result = validateDemoLogin('123456789', '0001');
    expect(result.ok).toBe(false);
    expect(result.message).toContain('Wrong username or password');
  });

  it('rejects a wrong username', () => {
    expect(validateDemoLogin('123456788', '0000').ok).toBe(false);
  });

  it('rejects empty and non-string input', () => {
    expect(validateDemoLogin('', '').ok).toBe(false);
    expect(validateDemoLogin(null, '0000').ok).toBe(false);
    expect(validateDemoLogin('123456789', 0).ok).toBe(false);
  });

  it('does not trim the password', () => {
    expect(validateDemoLogin('123456789', ' 0000').ok).toBe(false);
    expect(validateDemoLogin('123456789', '0000 ').ok).toBe(false);
  });
});

describe('demo user and profile', () => {
  it('is always a student, never a teacher', () => {
    expect(demoUser().email).toBe('123456789');
    expect(demoProfile().role).toBe('student');
    expect(demoProfile().id).toBe('demo-user');
  });

  it('demo student profile is linked to Aarav Sharma (S01)', () => {
    expect(demoProfile().student_id).toBe('S01');
  });

  it('demo parent preview is a parent linked to Aarav Sharma (S01)', async () => {
    const { demoParentProfile, demoParentUser } = await import('../src/services/demoAuth.js');
    expect(demoParentUser().email).toBe('parent');
    expect(demoParentUser().id).toBe('demo-parent');
    expect(demoParentProfile().role).toBe('parent');
    expect(demoParentProfile().display_name).toBe('Demo Parent');
    expect(demoParentProfile().student_id).toBe('S01');
  });

  it('demo teacher preview is a teacher', async () => {
    const { demoTeacherProfile, demoTeacherUser } = await import('../src/services/demoAuth.js');
    expect(demoTeacherUser().email).toBe('teacher');
    expect(demoTeacherProfile().role).toBe('teacher');
  });
});

describe('demo login through AuthProvider', () => {
  it('signs in as a student and never as a teacher', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    expect(latest.user).toBe(null);
    await act(async () => {
      await latest.signInDemo('123456789', '0000');
    });
    expect(latest.user?.email).toBe('123456789');
    expect(latest.role).toBe('student');
    expect(latest.isStudent).toBe(true);
    expect(latest.isTeacher).toBe(false);
    expect(hasDemoSession()).toBe(true);
  });

  it('signs in as the demo teacher preview with teacher access', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInDemo('teacher', '0000');
    });
    expect(latest.user?.email).toBe('teacher');
    expect(latest.role).toBe('teacher');
    expect(latest.isTeacher).toBe(true);
    expect(latest.isStudent).toBe(false);
  });

  it('signs in as the demo parent preview with parent access', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInDemo('parent', '0000');
    });
    expect(latest.user?.email).toBe('parent');
    expect(latest.role).toBe('parent');
    expect(latest.isParent).toBe(true);
    expect(latest.isTeacher).toBe(false);
    expect(latest.isStudent).toBe(false);
    expect(latest.profile?.student_id).toBe('S01');
    expect(hasDemoSession()).toBe(true);
  });

  it('rejects wrong credentials without signing in', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await expect(
      act(async () => {
        await latest.signInDemo('123456789', '9999');
      })
    ).rejects.toThrow('Wrong username or password');
    expect(latest.user).toBe(null);
    expect(hasDemoSession()).toBe(false);
  });

  it('does NOT restore the demo session on a fresh mount — the gate shows again', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInDemo('123456789', '0000');
    });
    expect(latest.user?.email).toBe('123456789');
    // Remount: a fresh load never restores the session — you sign in again.
    act(() => root.unmount());
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    expect(latest.user).toBe(null);
    expect(latest.role).toBe(null);
  });

  it('signs out and clears the saved session', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInDemo('123456789', '0000');
    });
    expect(hasDemoSession()).toBe(true);
    await act(async () => {
      await latest.signOut();
    });
    expect(latest.user).toBe(null);
    expect(hasDemoSession()).toBe(false);
  });

  it('signs the demo parent out and clears the saved session', async () => {
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInDemo('parent', '0000');
    });
    expect(hasDemoSession()).toBe(true);
    await act(async () => {
      await latest.signOut();
    });
    expect(latest.user).toBe(null);
    expect(hasDemoSession()).toBe(false);
  });
});

describe('demo login and teacher pages', () => {
  it('signed-in demo student gets the teacher-only message', async () => {
    const { TeacherGate } = await import('../src/teacherRoutes.js');
    renderInto(
      <AuthProvider>
        <TeacherGate>
          <p>Teacher content</p>
        </TeacherGate>
        <Probe />
      </AuthProvider>
    );
    expect(container.textContent).toContain('Teacher content');
    await act(async () => {
      await latest.signInDemo('123456789', '0000');
    });
    expect(container.textContent).toContain('Teacher-only page');
    expect(container.textContent).not.toContain('Teacher content');
  });

  it('signed-in demo teacher sees the teacher page', async () => {
    const { TeacherGate } = await import('../src/teacherRoutes.js');
    renderInto(
      <AuthProvider>
        <TeacherGate>
          <p>Teacher content</p>
        </TeacherGate>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await latest.signInDemo('teacher', '0000');
    });
    expect(container.textContent).toContain('Teacher content');
    expect(container.textContent).not.toContain('Teacher-only page');
  });

  it('signed-out demo visitor still sees the demo teacher view', async () => {
    const { TeacherGate } = await import('../src/teacherRoutes.js');
    renderInto(
      <AuthProvider>
        <TeacherGate>
          <p>Teacher content</p>
        </TeacherGate>
        <Probe />
      </AuthProvider>
    );
    expect(container.textContent).toContain('Teacher content');
    expect(latest.user).toBe(null);
  });
});

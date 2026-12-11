import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import { AuthProvider, RequireRole, useAuth } from '../src/context/AuthContext.jsx';
import {
  isStudentRole,
  isTeacherRole,
  isValidEmail,
  normalizeRole,
  sanitizeText,
  validatePassword
} from '../src/services/auth.js';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;

function renderInto(node) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return container;
}

afterEach(() => {
  if (root) {
    act(() => root.unmount());
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
});

describe('auth validation helpers', () => {
  it('isValidEmail accepts real addresses and rejects the rest', () => {
    expect(isValidEmail('teacher@school.in')).toBe(true);
    expect(isValidEmail('  student@example.com  ')).toBe(true);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('missing-domain@')).toBe(false);
    expect(isValidEmail('@missing-local.com')).toBe(false);
    expect(isValidEmail('')).toBe(false);
  });

  it('validatePassword requires at least 8 characters', () => {
    const short = validatePassword('secret1');
    expect(short.ok).toBe(false);
    expect(short.message).toContain('8');
    expect(validatePassword('long-enough').ok).toBe(true);
    expect(validatePassword('').ok).toBe(false);
  });

  it('sanitizeText trims, strips control characters and caps length', () => {
    expect(sanitizeText('  hello  ', 10)).toBe('hello');
    expect(sanitizeText('a\u0007b', 10)).toBe('ab');
    expect(sanitizeText('abcdefghij', 5)).toBe('abcde');
    expect(sanitizeText(42, 10)).toBe('');
  });
});

describe('role helpers', () => {
  it('normalizeRole passes teacher/student through and rejects the rest', () => {
    expect(normalizeRole('teacher')).toBe('teacher');
    expect(normalizeRole('student')).toBe('student');
    expect(normalizeRole('admin')).toBeNull();
    expect(normalizeRole(undefined)).toBeNull();
  });

  it('isTeacherRole / isStudentRole match exactly one role each', () => {
    expect(isTeacherRole('teacher')).toBe(true);
    expect(isTeacherRole('student')).toBe(false);
    expect(isStudentRole('student')).toBe(true);
    expect(isStudentRole('teacher')).toBe(false);
  });
});

describe('AuthProvider in demo mode', () => {
  it('reports no user, no loading and unconfigured', () => {
    let captured = null;
    function Probe() {
      captured = useAuth();
      return null;
    }
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    expect(captured.configured).toBe(false);
    expect(captured.loading).toBe(false);
    expect(captured.user).toBeNull();
    expect(captured.profile).toBeNull();
    expect(captured.role).toBeNull();
    expect(captured.isTeacher).toBe(false);
    expect(captured.isStudent).toBe(false);
  });

  it('signUp rejects in demo mode because Supabase is not configured', async () => {
    let captured = null;
    function Probe() {
      captured = useAuth();
      return null;
    }
    renderInto(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    await act(async () => {
      await expect(
        captured.signUp({
          email: 'teacher@school.in',
          password: 'long-enough',
          displayName: 'Ms Rao',
          role: 'teacher'
        })
      ).rejects.toThrow(/not configured/);
    });
    expect(captured.error).toMatch(/not configured/);
  });

  it('RequireRole renders the fallback when nobody is signed in', () => {
    const el = renderInto(
      <AuthProvider>
        <RequireRole role="teacher" fallback={<p>teachers only</p>}>
          <p>secret teacher page</p>
        </RequireRole>
      </AuthProvider>
    );
    expect(el.textContent).toContain('teachers only');
    expect(el.textContent).not.toContain('secret teacher page');
  });
});

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, beforeEach, vi } from 'vitest';
import { AppProvider, useApp } from '../src/context/AppContext.jsx';
import { FEEDBACK_STORAGE_KEY } from '../src/services/feedback.js';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// AppProvider reads the signed-in profile through useAuth(), which
// throws without an AuthProvider. Mock the auth context module so
// these tests can render AppProvider with a chosen profile — the real
// AuthProvider is exercised by tests/app.test.jsx and
// tests/consolidation.test.jsx instead.
const mockAuth = vi.hoisted(() => ({ profile: null }));

vi.mock('../src/context/AuthContext.jsx', () => ({
  useAuth: () => ({ profile: mockAuth.profile })
}));

/** @type {import('../src/services/auth.js').Profile} */
const DEMO_TEACHER = {
  id: 'demo-teacher',
  email: 'teacher',
  display_name: 'Demo Teacher',
  role: 'teacher',
  student_id: null
};

/** @type {import('../src/services/auth.js').Profile} */
const STUDENT_S02 = {
  id: 'student-user',
  email: 'diya@school.in',
  display_name: 'Diya Patel',
  role: 'student',
  student_id: 'S02'
};

/** @type {import('../src/services/auth.js').Profile} */
const PARENT_S01 = {
  id: 'parent-user',
  email: 'parent@example.com',
  display_name: 'Demo Parent',
  role: 'parent',
  student_id: 'S01'
};

let root = null;
let container = null;
let captured = null;

function Probe() {
  captured = useApp();
  return null;
}

/**
 * @param {import('../src/services/auth.js').Profile | null} profile
 */
function renderWithProfile(profile) {
  mockAuth.profile = profile;
  localStorage.removeItem(FEEDBACK_STORAGE_KEY);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
  });
  return captured;
}

beforeEach(() => {
  mockAuth.profile = null;
  captured = null;
  localStorage.removeItem(FEEDBACK_STORAGE_KEY);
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
  mockAuth.profile = null;
  localStorage.removeItem(FEEDBACK_STORAGE_KEY);
});

describe('AppContext feedback (demo teacher)', () => {
  it('starts with the two seeded demo entries', () => {
    const ctx = renderWithProfile(DEMO_TEACHER);
    expect(ctx.feedback).toHaveLength(2);
    expect(ctx.feedback[0].id).toBe('FB-SEED-2');
    expect(ctx.feedback[1].id).toBe('FB-SEED-1');
  });

  it('addFeedback appends the row and an audit entry, newest first', () => {
    const ctx = renderWithProfile(DEMO_TEACHER);
    const auditBefore = ctx.auditLog.length;
    /** @type {import('../src/services/feedback.js').Feedback} */
    let saved;
    act(() => {
      saved = ctx.addFeedback('S01', 'Keep practising Algebra daily.');
    });
    expect(saved.id).toMatch(/^FB-/);
    expect(saved.studentId).toBe('S01');
    expect(saved.teacherId).toBe('demo-teacher');
    expect(saved.teacherName).toBe('Demo Teacher');
    expect(saved.body).toBe('Keep practising Algebra daily.');
    expect(captured.feedback).toHaveLength(3);
    expect(captured.feedback[0].id).toBe(saved.id);
    const added = captured.auditLog.filter((e) => e.action === 'FEEDBACK_ADDED');
    expect(added).toHaveLength(1);
    expect(added[0].actor).toBe('teacher');
    expect(added[0].details).toContain('S01: feedback from Demo Teacher');
    expect(added[0].details).toContain('Keep practising Algebra daily.');
    expect(captured.auditLog.length).toBe(auditBefore + 1);
  });

  it('addFeedback validates the student and the body', () => {
    const ctx = renderWithProfile(DEMO_TEACHER);
    expect(() => {
      act(() => {
        ctx.addFeedback('S99', 'Hi.');
      });
    }).toThrow(/Unknown student: S99/);
    expect(() => {
      act(() => {
        ctx.addFeedback('S01', '   ');
      });
    }).toThrow(/Write some feedback first/);
    expect(captured.feedback).toHaveLength(2);
  });

  it('a teacher selects freely and sees the whole class assigned', () => {
    const ctx = renderWithProfile(DEMO_TEACHER);
    expect(ctx.selectedStudent).toBe('S01');
    expect(ctx.assignedStudentIds).toEqual([
      'S01',
      'S02',
      'S03',
      'S04',
      'S05',
      'S06',
      'S07',
      'S08'
    ]);
    expect(ctx.linkedChildId).toBeNull();
    act(() => {
      ctx.setSelectedStudent('S05');
    });
    expect(captured.selectedStudent).toBe('S05');
  });
});

describe('AppContext feedback (non-teacher)', () => {
  it('a student profile auto-scopes the selection and cannot write feedback', () => {
    const ctx = renderWithProfile(STUDENT_S02);
    expect(ctx.selectedStudent).toBe('S02');
    expect(ctx.assignedStudentIds).toEqual([
      'S01',
      'S02',
      'S03',
      'S04',
      'S05',
      'S06',
      'S07',
      'S08'
    ]);
    expect(ctx.linkedChildId).toBeNull();
    act(() => {
      ctx.setSelectedStudent('S05');
    });
    expect(captured.selectedStudent).toBe('S02');
    expect(() => {
      act(() => {
        ctx.addFeedback('S02', 'Trying to write my own feedback.');
      });
    }).toThrow(/Only a teacher can write feedback/);
    expect(captured.feedback).toHaveLength(2);
  });

  it('a parent profile scopes to the linked child and cannot write feedback', () => {
    const ctx = renderWithProfile(PARENT_S01);
    expect(ctx.selectedStudent).toBe('S01');
    expect(ctx.linkedChildId).toBe('S01');
    act(() => {
      ctx.setSelectedStudent('S03');
    });
    expect(captured.selectedStudent).toBe('S01');
    expect(() => {
      act(() => {
        ctx.addFeedback('S01', 'Parent trying to write feedback.');
      });
    }).toThrow(/Only a teacher can write feedback/);
  });

  it('no profile behaves exactly as before: unscoped selection, no feedback writes', () => {
    const ctx = renderWithProfile(null);
    expect(ctx.selectedStudent).toBe('S01');
    expect(ctx.linkedChildId).toBeNull();
    expect(ctx.assignedStudentIds).toEqual([
      'S01',
      'S02',
      'S03',
      'S04',
      'S05',
      'S06',
      'S07',
      'S08'
    ]);
    act(() => {
      ctx.setSelectedStudent('S05');
    });
    expect(captured.selectedStudent).toBe('S05');
    expect(() => {
      act(() => {
        ctx.addFeedback('S01', 'Nobody signed in.');
      });
    }).toThrow(/Only a teacher can write feedback/);
    expect(captured.feedback).toHaveLength(2);
  });
});

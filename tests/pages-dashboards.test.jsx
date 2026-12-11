/**
 * @file Role dashboards: student / teacher / parent, plus the scoping
 * shim and the scoped student picker on the existing analytics pages.
 *
 * Auth and app state are mocked (vi.hoisted) so each role can be
 * rendered with a fixed profile; the mistake log itself is the real
 * seeded demo data, analysed with the real engine.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, vi } from 'vitest';
import { MISTAKES, STUDENTS, TESTS } from '../src/data/index.js';
import { analyseAll } from '../src/services/index.js';
import StudentDashboard from '../src/pages/StudentDashboard.jsx';
import TeacherDashboard from '../src/pages/TeacherDashboard.jsx';
import ParentDashboard from '../src/pages/ParentDashboard.jsx';
import ErrorProfilePage from '../src/pages/ErrorProfile.jsx';
import {
  canViewStudent,
  filterMistakesForRole,
  scopedStudentId,
  visibleStudentIds
} from '../src/services/access.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({ auth: null, app: null }));
vi.mock('../src/context/AuthContext.jsx', () => ({ useAuth: () => mocks.auth }));
vi.mock('../src/context/AppContext.jsx', () => ({ useApp: () => mocks.app }));

const analysis = analyseAll(MISTAKES, STUDENTS);
const OTHER_STUDENT_NAMES = STUDENTS.filter((s) => s.id !== 'S01').map((s) => s.name);

function baseApp(overrides = {}) {
  return {
    mistakes: analysis.mistakes,
    profiles: analysis.profiles,
    classProfile: analysis.classProfile,
    kpis: analysis.kpis,
    trend: analysis.trend,
    students: STUDENTS,
    tests: TESTS,
    assignments: [],
    feedback: [],
    isOwnMistake: () => false,
    deleteMistake: vi.fn(() => 'M-000'),
    editMistake: vi.fn(),
    addFeedback: vi.fn(
      (studentId, body) =>
        ({
          id: 'F-new',
          studentId,
          teacherId: 'demo-teacher',
          teacherName: 'Demo Teacher',
          body,
          createdAt: '2026-12-01T00:00:00.000Z'
        })
    ),
    assignedStudentIds: STUDENTS.map((s) => s.id),
    selectedStudent: 'S01',
    setSelectedStudent: vi.fn(),
    connected: false,
    ...overrides
  };
}

function authFor(role, profileOverrides = {}) {
  const profile = {
    id: `${role}-user`,
    email: `${role}@demo`,
    display_name: `${role} user`,
    role,
    student_id: null,
    ...profileOverrides
  };
  return {
    user: { id: profile.id, email: profile.email },
    profile,
    role,
    isTeacher: role === 'teacher',
    isStudent: role === 'student',
    isParent: role === 'parent'
  };
}

let root = null;
let container = null;

function renderPage(node) {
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

function setInputValue(el, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')
    .set;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function setSelectValue(el, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

describe('role scoping (src/services/access.js)', () => {
  it('scopedStudentId: student/parent → student_id, teacher → null', () => {
    expect(scopedStudentId({ role: 'student', student_id: 'S01' })).toBe('S01');
    expect(scopedStudentId({ role: 'parent', student_id: 'S02' })).toBe('S02');
    expect(scopedStudentId({ role: 'teacher', student_id: null })).toBeNull();
    expect(scopedStudentId(null)).toBeNull();
  });

  it('scopedStudentId: the demo student profile carries student_id S01; an unlinked student is null', () => {
    expect(scopedStudentId({ id: 'demo-user', role: 'student', student_id: 'S01' })).toBe('S01');
    expect(scopedStudentId({ id: 'local-1', role: 'student', student_id: null })).toBeNull();
  });

  it('scopedStudentId: an unlinked parent never falls back to S01', () => {
    expect(scopedStudentId({ id: 'local-2', role: 'parent', student_id: null })).toBeNull();
  });

  it('visibleStudentIds / canViewStudent: teacher sees assigned, student sees only self', () => {
    const teacher = { role: 'teacher', student_id: null };
    expect(visibleStudentIds(teacher, STUDENTS, ['S01', 'S02'])).toEqual(['S01', 'S02']);
    expect(canViewStudent(teacher, 'S02', STUDENTS, ['S01', 'S02'])).toBe(true);
    expect(canViewStudent(teacher, 'S03', STUDENTS, ['S01', 'S02'])).toBe(false);
    const student = { role: 'student', student_id: 'S01' };
    expect(visibleStudentIds(student, STUDENTS, undefined)).toEqual(['S01']);
    expect(canViewStudent(student, 'S01', STUDENTS, undefined)).toBe(true);
    expect(canViewStudent(student, 'S02', STUDENTS, undefined)).toBe(false);
  });

  it('filterMistakesForRole: a student sees only their own rows', () => {
    const student = { role: 'student', student_id: 'S01' };
    const rows = filterMistakesForRole(MISTAKES, student, STUDENTS, undefined);
    expect(rows.length).toBe(30);
    expect(rows.every((m) => m.studentId === 'S01')).toBe(true);
    const unlinked = { role: 'parent', student_id: null };
    expect(filterMistakesForRole(MISTAKES, unlinked, STUDENTS, undefined)).toEqual([]);
  });
});

describe('StudentDashboard', () => {
  it('shows only the signed-in student’s own data, never another student’s name', () => {
    mocks.auth = authFor('student', { id: 'demo-user', student_id: 'S01' });
    mocks.app = baseApp();
    const el = renderPage(<StudentDashboard />);
    expect(el.textContent).toContain('My Dashboard');
    expect(el.textContent).toContain('Aarav Sharma');
    expect(el.textContent).toContain('Demo — simulated data only');
    // S01's real numbers from the log: 30 mistakes, 73 marks lost,
    // costliest topic Algebra, latest test (Pre-Board) 226 / 240.
    expect(el.textContent).toContain('Algebra');
    expect(el.textContent).toContain('226 / 240');
    for (const name of OTHER_STUDENT_NAMES) {
      expect(el.textContent, `must not leak ${name}`).not.toContain(name);
    }
  });

  it('shows only that student’s feedback, with an honest empty state when there is none', () => {
    mocks.auth = authFor('student', { id: 'demo-user', student_id: 'S01' });
    mocks.app = baseApp({
      feedback: [
        {
          id: 'F1',
          studentId: 'S01',
          teacherId: 'demo-teacher',
          teacherName: 'Demo Teacher',
          body: 'Revise Algebra factorisation this week.',
          createdAt: '2026-12-01T00:00:00.000Z'
        },
        {
          id: 'F2',
          studentId: 'S02',
          teacherId: 'demo-teacher',
          teacherName: 'Demo Teacher',
          body: 'This is for Diya, not Aarav.',
          createdAt: '2026-12-01T00:00:00.000Z'
        }
      ]
    });
    const el = renderPage(<StudentDashboard />);
    expect(el.textContent).toContain('Revise Algebra factorisation this week.');
    expect(el.textContent).not.toContain('This is for Diya, not Aarav.');
    expect(el.textContent).not.toContain('Diya Patel');

    mocks.app = baseApp({ feedback: [] });
    const el2 = renderPage(<StudentDashboard />);
    expect(el2.textContent).toContain('No feedback from your teacher yet.');
  });

  it('shows an honest empty state for a student account with no linked student', () => {
    mocks.auth = authFor('student', { id: 'local-9', student_id: null });
    mocks.app = baseApp();
    const el = renderPage(<StudentDashboard />);
    expect(el.textContent).toContain('No student is linked to this account yet.');
    for (const name of STUDENTS.map((s) => s.name)) {
      expect(el.textContent, `must not leak ${name}`).not.toContain(name);
    }
  });
});

describe('ParentDashboard', () => {
  it('shows only the linked child’s data, never another child’s name', () => {
    mocks.auth = authFor('parent', { id: 'parent-1', student_id: 'S01' });
    mocks.app = baseApp({
      feedback: [
        {
          id: 'F1',
          studentId: 'S01',
          teacherId: 'demo-teacher',
          teacherName: 'Demo Teacher',
          body: 'Aarav is improving in Algebra.',
          createdAt: '2026-12-01T00:00:00.000Z'
        }
      ]
    });
    const el = renderPage(<ParentDashboard />);
    expect(el.textContent).toContain('Parent Dashboard');
    expect(el.textContent).toContain('Aarav Sharma');
    expect(el.textContent).toContain('Demo — simulated data only');
    expect(el.textContent).toContain('Aarav is improving in Algebra.');
    expect(el.textContent).toContain('226 / 240');
    for (const name of OTHER_STUDENT_NAMES) {
      expect(el.textContent, `must not leak ${name}`).not.toContain(name);
    }
  });

  it('shows an honest empty state when no child is linked — never another child', () => {
    mocks.auth = authFor('parent', { id: 'parent-2', student_id: null });
    mocks.app = baseApp();
    const el = renderPage(<ParentDashboard />);
    expect(el.textContent).toContain('No child is linked to this account yet.');
    for (const name of STUDENTS.map((s) => s.name)) {
      expect(el.textContent, `must not leak ${name}`).not.toContain(name);
    }
  });
});

describe('TeacherDashboard', () => {
  it('lists all assigned students with the feedback composer', () => {
    mocks.auth = authFor('teacher', { id: 'demo-teacher', student_id: null });
    mocks.app = baseApp();
    const el = renderPage(<TeacherDashboard />);
    expect(el.textContent).toContain('Teacher Dashboard');
    expect(el.textContent).toContain('Demo class — all 8 students are assigned');
    for (const s of STUDENTS) {
      expect(el.textContent).toContain(s.name);
    }
    expect(el.textContent).toContain('Students who need attention');
    expect(el.textContent).toContain('Common mistakes');
    expect(el.textContent).toContain('Write feedback');
    expect(el.querySelector('textarea')).not.toBeNull();
    expect(el.textContent).toContain('Send feedback');
    expect(el.textContent).toContain('Class Overview');
    expect(el.textContent).toContain('My Students');
  });

  it('sends feedback through addFeedback for the chosen assigned student', async () => {
    mocks.auth = authFor('teacher', { id: 'demo-teacher', student_id: null });
    mocks.app = baseApp();
    const el = renderPage(<TeacherDashboard />);
    const textarea = el.querySelector('textarea');
    const select = el.querySelector('select');
    setInputValue(textarea, 'Focus on Algebra basics this week.');
    setSelectValue(select, 'S02');
    const form = el.querySelector('form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mocks.app.addFeedback).toHaveBeenCalledWith(
      'S02',
      'Focus on Algebra basics this week.'
    );
    expect(el.textContent).toContain('Feedback sent to Diya Patel.');
  });

  it('rejects empty feedback without calling addFeedback', async () => {
    mocks.auth = authFor('teacher', { id: 'demo-teacher', student_id: null });
    mocks.app = baseApp();
    const el = renderPage(<TeacherDashboard />);
    const form = el.querySelector('form');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(mocks.app.addFeedback).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Write the feedback before sending it.');
  });
});

describe('scoped student picker on existing pages', () => {
  it('Error Profile: a student sees "Viewing: Aarav Sharma" and no student picker', () => {
    mocks.auth = authFor('student', { id: 'demo-user', student_id: 'S01' });
    mocks.app = baseApp();
    const el = renderPage(<ErrorProfilePage />);
    expect(el.textContent).toContain('Viewing: Aarav Sharma');
    // No select on the page may offer another student (the AI
    // analyser's mistake picker is a select too, but it only lists
    // this student's own mistakes).
    for (const select of el.querySelectorAll('select')) {
      expect(select.textContent).not.toContain('Diya Patel');
      expect(select.textContent).not.toContain('Kabir Singh');
    }
    expect(el.textContent).not.toContain('Diya Patel');
  });

  it('Error Profile: a teacher keeps the full student picker', () => {
    mocks.auth = authFor('teacher', { id: 'demo-teacher', student_id: null });
    mocks.app = baseApp();
    const el = renderPage(<ErrorProfilePage />);
    expect(el.querySelector('select')).not.toBeNull();
    expect(el.textContent).toContain('Error Profile');
  });
});

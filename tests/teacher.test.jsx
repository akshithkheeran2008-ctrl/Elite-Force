import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, vi } from 'vitest';
import { AuthProvider } from '../src/context/AuthContext.jsx';
import { AppProvider } from '../src/context/AppContext.jsx';
import TeacherStudentsPage from '../src/pages/TeacherStudents.jsx';
import TeacherTestsPage from '../src/pages/TeacherTests.jsx';
import TeacherAnalyticsPage from '../src/pages/TeacherAnalytics.jsx';
import TeacherStudentReportPage from '../src/pages/TeacherStudentReport.jsx';
import { TEACHER_ROUTES } from '../src/teacherRoutes.js';
import { MISTAKES, STUDENTS, TESTS } from '../src/data/index.js';
import { analyseAll } from '../src/services/index.js';
import { answerQuestion } from '../src/services/chatbot.js';
import { compareStudent } from '../src/services/compare.js';
import { demoRecords, mapStudentRow } from '../src/services/store.js';
import {
  addStudent,
  classAggregates,
  createAssignment,
  createTest,
  isOwnStudent,
  listOwnStudents,
  removeStudent,
  studentReportData,
  validateAssignmentInput,
  validateStudentInput,
  validateTestInput
} from '../src/services/teacher.js';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const MIGRATION_004 = readFileSync(
  join(process.cwd(), 'supabase/migrations/004_role_hardening.sql'),
  'utf8'
);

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

function renderPage(node) {
  return renderInto(
    <AuthProvider>
      <AppProvider>{node}</AppProvider>
    </AuthProvider>
  );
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
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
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

function click(el) {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

function submitForm(form) {
  act(() => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
}

function findButton(text) {
  const btn = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  expect(btn, `button "${text}"`).not.toBeUndefined();
  return btn;
}

describe('migration 004 — role hardening SQL', () => {
  it('forces every new profile to role student, ignoring sign-up metadata', () => {
    expect(MIGRATION_004).toContain('create or replace function public.handle_new_user()');
    // Scope the check to the trigger body (the file's own comments
    // mention the old behaviour, so a whole-file check would be wrong).
    const start = MIGRATION_004.indexOf('create or replace function public.handle_new_user()');
    const end = MIGRATION_004.indexOf('$$;', start);
    const triggerBody = MIGRATION_004.slice(start, end);
    // The trigger body must never read a role out of the sign-up metadata…
    expect(triggerBody).not.toContain("raw_user_meta_data ->> 'role'");
    // …and the profile insert hardcodes 'student'.
    expect(triggerBody).toContain("'student',");
  });

  it('links a new profile to a pre-created student row by email', () => {
    expect(MIGRATION_004).toContain(
      'alter table public.students add column if not exists email text'
    );
    expect(MIGRATION_004).toContain('students_email_unique_idx');
    expect(MIGRATION_004).toContain('lower(s.email) = lower(new.email)');
    expect(MIGRATION_004).toContain('set student_id = s.id');
    expect(MIGRATION_004).toContain('set user_id = new.id');
  });

  it('gives users no way to update their own profiles.role', () => {
    // No UPDATE policy that lets a user change their role…
    expect(MIGRATION_004).not.toContain('create policy "profiles_update_own"');
    // …only a display-name-only policy whose WITH CHECK pins the role…
    expect(MIGRATION_004).toContain('create policy "profiles_update_display_name_only"');
    expect(MIGRATION_004).toContain('role = (');
    // …plus the column privilege revoked from the app roles.
    expect(MIGRATION_004).toContain('revoke update (role) on public.profiles from authenticated');
    expect(MIGRATION_004).toContain('revoke update (role) on public.profiles from anon');
  });

  it('adds the teacher-only assignments table with RLS', () => {
    expect(MIGRATION_004).toContain('create table if not exists public.assignments');
    expect(MIGRATION_004).toContain('teacher_id uuid not null');
    expect(MIGRATION_004).toContain('test_id uuid not null');
    expect(MIGRATION_004).toContain('due_date date');
    expect(MIGRATION_004).toContain('student_ids uuid[]');
    expect(MIGRATION_004).toContain('assignments_teacher_own');
    expect(MIGRATION_004).toContain('teacher_id = auth.uid()');
  });

  it('documents the exact admin SQL for promoting a teacher', () => {
    expect(MIGRATION_004).toContain("update public.profiles set role = 'teacher'");
    expect(MIGRATION_004).toContain("update public.profiles set role = 'student'");
  });
});

describe('teacher.js — students', () => {
  const owned = [
    { id: 'S01', name: 'Aarav Sharma', grade: 'Class 10-A', createdBy: 'teacher-1' },
    { id: 'S02', name: 'Diya Patel', grade: 'Class 10-A', createdBy: 'teacher-2' },
    { id: 'S03', name: 'Kabir Singh', grade: 'Class 10-A' }
  ];

  it('listOwnStudents returns the teacher’s own rows plus unowned ones', () => {
    expect(listOwnStudents(owned, 'teacher-1').map((s) => s.id)).toEqual(['S01', 'S03']);
    expect(listOwnStudents(owned, 'teacher-2').map((s) => s.id)).toEqual(['S02', 'S03']);
    expect(listOwnStudents(owned, '')).toHaveLength(3);
  });

  it('isOwnStudent scopes by createdBy and returns false for unknown ids', () => {
    expect(isOwnStudent(owned, 'S01', 'teacher-1')).toBe(true);
    expect(isOwnStudent(owned, 'S02', 'teacher-1')).toBe(false);
    expect(isOwnStudent(owned, 'S03', 'teacher-1')).toBe(true);
    expect(isOwnStudent(owned, 'S99', 'teacher-1')).toBe(false);
    expect(isOwnStudent(owned, 'S02', '')).toBe(true);
  });

  it('validateStudentInput rejects short, long, duplicate and gradeless names', () => {
    expect(() => validateStudentInput('', 'Class 10-A', STUDENTS)).toThrow(/at least 2 characters/);
    expect(() => validateStudentInput('A', 'Class 10-A', STUDENTS)).toThrow(
      /at least 2 characters/
    );
    expect(() => validateStudentInput('N'.repeat(81), 'Class 10-A', STUDENTS)).toThrow(
      /at most 80/
    );
    expect(() => validateStudentInput('Aarav Sharma', 'Class 10-A', STUDENTS)).toThrow(
      /already a student/
    );
    expect(() => validateStudentInput('aarav sharma', 'Class 10-A', STUDENTS)).toThrow(
      /already a student/
    );
    expect(() => validateStudentInput('New Kid', '', STUDENTS)).toThrow(/Grade is required/);
    expect(() => validateStudentInput('New Kid', 'G'.repeat(41), STUDENTS)).toThrow(/at most 40/);
    expect(validateStudentInput('  New Kid ', ' Class 10-A ', STUDENTS)).toEqual({
      name: 'New Kid',
      grade: 'Class 10-A'
    });
  });

  it('addStudent builds a validated record with a local id', () => {
    const added = addStudent(STUDENTS, { name: 'New Kid', grade: 'Class 10-A' }, 'teacher-1');
    expect(added.name).toBe('New Kid');
    expect(added.grade).toBe('Class 10-A');
    expect(added.createdBy).toBe('teacher-1');
    expect(added.id.startsWith('local-student-')).toBe(true);
    expect(() => addStudent(STUDENTS, { name: 'Aarav Sharma', grade: 'Class 10-A' }, '')).toThrow(
      /already a student/
    );
  });

  it('removeStudent removes only the teacher’s own students', () => {
    expect(removeStudent(owned, 'S01', 'teacher-1').map((s) => s.id)).toEqual(['S02', 'S03']);
    expect(removeStudent(owned, 'S02', '').map((s) => s.id)).toEqual(['S01', 'S03']);
    expect(() => removeStudent(owned, 'S02', 'teacher-1')).toThrow(
      /only remove students you added/
    );
    expect(() => removeStudent(owned, 'S99', 'teacher-1')).toThrow(/Unknown student/);
  });
});

describe('teacher.js — tests and assignments', () => {
  it('validateTestInput rejects bad names, dates and totals', () => {
    expect(() => validateTestInput('T', '', 240)).toThrow(/at least 2 characters/);
    expect(() => validateTestInput('Unit Test 4', '2026-02-30', 240)).toThrow(/real calendar date/);
    expect(() => validateTestInput('Unit Test 4', '15-12-2026', 240)).toThrow(/real calendar date/);
    expect(() => validateTestInput('Unit Test 4', '', 0)).toThrow(/between 1 and 1000/);
    expect(() => validateTestInput('Unit Test 4', '', 1001)).toThrow(/between 1 and 1000/);
    expect(() => validateTestInput('Unit Test 4', '', 240.5)).toThrow(/between 1 and 1000/);
    expect(validateTestInput('Unit Test 4', '2026-12-15', '240')).toEqual({
      name: 'Unit Test 4',
      date: '2026-12-15',
      totalMarks: 240
    });
    expect(validateTestInput('Unit Test 4', '', 240).date).toBe('');
  });

  it('createTest builds a validated record with a local id', () => {
    const test = createTest({ name: 'Unit Test 4', date: '2026-12-15', totalMarks: 240 });
    expect(test).toMatchObject({ name: 'Unit Test 4', date: '2026-12-15', totalMarks: 240 });
    expect(test.id.startsWith('local-test-')).toBe(true);
  });

  it('validateAssignmentInput requires a known test, a due date and known students', () => {
    const two = STUDENTS.slice(0, 2);
    expect(() => validateAssignmentInput('T99', '2026-12-20', ['S01'], TESTS, two)).toThrow(
      /Unknown test/
    );
    expect(() => validateAssignmentInput('T1', '', ['S01'], TESTS, two)).toThrow(
      /Due date is required/
    );
    expect(() => validateAssignmentInput('T1', '2026-02-30', ['S01'], TESTS, two)).toThrow(
      /real calendar date/
    );
    expect(() => validateAssignmentInput('T1', '2026-12-20', [], TESTS, two)).toThrow(
      /at least one student/
    );
    expect(() => validateAssignmentInput('T1', '2026-12-20', ['S99'], TESTS, two)).toThrow(
      /Unknown student/
    );
    expect(validateAssignmentInput('T1', '2026-12-20', ['S01', 'S01', 'S02'], TESTS, two)).toEqual({
      testId: 'T1',
      dueDate: '2026-12-20',
      studentIds: ['S01', 'S02']
    });
  });

  it('createAssignment builds a validated, de-duplicated record', () => {
    const assignment = createAssignment(
      { testId: 'T1', dueDate: '2026-12-20', studentIds: ['S01', 'S01', 'S02'] },
      'teacher-1',
      TESTS,
      STUDENTS.slice(0, 2)
    );
    expect(assignment).toMatchObject({
      testId: 'T1',
      dueDate: '2026-12-20',
      teacherId: 'teacher-1',
      studentIds: ['S01', 'S02']
    });
    expect(assignment.id.startsWith('local-assignment-')).toBe(true);
  });
});

describe('teacher.js — class aggregates from real records', () => {
  it('recomputes the demo class totals from the log', () => {
    const agg = classAggregates(demoRecords());
    expect(agg.totalStudents).toBe(8);
    expect(agg.totalMistakes).toBe(165);
    expect(agg.totalMarksLost).toBe(360);
    expect(agg.avgMarksLostPerStudent).toBe(45);
    expect(agg.avgMistakesPerStudent).toBe(20.6);
    expect(agg.bySubject[0]).toEqual({ subject: 'Mathematics', count: 37, marksLost: 91 });
    expect(agg.byType.find((r) => r.type === 'conceptual')).toMatchObject({
      count: 49,
      marksLost: 154
    });
    expect(agg.byTopic[0]).toMatchObject({
      topic: 'Algebra',
      subject: 'Mathematics',
      marksLost: 57
    });
    expect(agg.trend.reduce((s, t) => s + t.marksLost, 0)).toBe(360);
  });

  it('finds the real gaps and derives rule-based recommendations from them', () => {
    const agg = classAggregates(demoRecords());
    expect(agg.gaps[0]).toMatchObject({ kind: 'type', marksLost: 154 });
    expect(agg.gaps.some((g) => g.kind === 'topic' && g.label === 'Algebra (Mathematics)')).toBe(
      true
    );
    expect(agg.gaps.some((g) => g.kind === 'subject' && g.label === 'Mathematics')).toBe(true);
    expect(agg.gaps.length).toBeLessThanOrEqual(5);
    expect(agg.recommendations.length).toBeGreaterThan(0);
    expect(agg.recommendations.join(' ')).toContain('Algebra');
    expect(agg.recommendations.join(' ')).toContain('154');
  });

  it('reports no gaps and no marks lost for an empty log', () => {
    const agg = classAggregates({ ...demoRecords(), mistakes: [] });
    expect(agg.totalMistakes).toBe(0);
    expect(agg.totalMarksLost).toBe(0);
    expect(agg.gaps).toEqual([]);
    expect(agg.recommendations.join(' ')).toContain('No marks lost');
  });
});

describe('teacher.js — student report scoping', () => {
  it('builds Aarav’s report from the engine', () => {
    const report = studentReportData(demoRecords(), 'S01', '');
    expect(report.student.name).toBe('Aarav Sharma');
    expect(report.profile.totalMistakes).toBe(30);
    expect(report.profile.totalMarksLost).toBe(73);
    expect(report.plan.steps[0].focus).toBe('Algebra (Mathematics)');
    expect(report.plan.totalRecoverable).toBeGreaterThan(0);
    expect(report.compare.rank).toBe(8);
    expect(report.compare.totalStudents).toBe(8);
    expect(report.simulations).toHaveLength(4);
    expect(report.simulations.find((s) => s.errorType === 'conceptual').recoverable).toBe(30.8);
  });

  it('refuses a student who belongs to another teacher', () => {
    const foreign = {
      ...demoRecords(),
      students: [
        { id: 'S01', name: 'Aarav Sharma', grade: 'Class 10-A', createdBy: 'teacher-2' },
        ...STUDENTS.slice(1)
      ]
    };
    expect(() => studentReportData(foreign, 'S01', 'teacher-1')).toThrow(/not in your class/);
    expect(() => studentReportData(demoRecords(), 'S99', '')).toThrow(/not in your class/);
  });
});

describe('store.js — teacher mapping', () => {
  it('mapStudentRow keeps createdBy when present and omits it otherwise', () => {
    expect(mapStudentRow({ id: 'x', name: 'N', grade: 'G', created_by: 'teacher-1' })).toEqual({
      id: 'x',
      name: 'N',
      grade: 'G',
      createdBy: 'teacher-1'
    });
    expect(mapStudentRow({ id: 'x', name: 'N', grade: 'G' })).toEqual({
      id: 'x',
      name: 'N',
      grade: 'G'
    });
  });
});

describe('roster from context — compare and chatbot', () => {
  it('compareStudent averages over the roster it is given', () => {
    const classified = analyseAll(MISTAKES).mistakes;
    const two = compareStudent(classified, 'S01', STUDENTS.slice(0, 2));
    expect(two.totalStudents).toBe(2);
    expect(two.classAvgMarksLost).toBe(65.5);
    expect(two.classAvgMistakes).toBe(30);
    expect(two.rank).toBe(2);
    const full = compareStudent(classified, 'S01');
    expect(full.totalStudents).toBe(8);
    expect(full.classAvgMarksLost).toBe(45);
    expect(full.rank).toBe(8);
  });

  it('answerQuestion answers about the roster it is given', () => {
    const data = analyseAll(MISTAKES);
    const two = STUDENTS.slice(0, 2);
    expect(answerQuestion('Compare Aarav', data, two)).toContain('ranked 2 of 2');
    expect(answerQuestion('Aarav Sharma', data, two)).toContain('Aarav Sharma (S01)');
    expect(answerQuestion('Kabir Singh', data, two)).toContain('No match');
    expect(answerQuestion('Who loses the most marks?', data, two)).toContain(
      'Aarav Sharma loses the most marks'
    );
    expect(answerQuestion('Compare Aarav', data)).toContain('ranked 8 of 8');
  });
});

describe('teacherRoutes', () => {
  it('exports four teacher routes with ids, labels and elements', () => {
    expect(TEACHER_ROUTES).toHaveLength(4);
    expect(TEACHER_ROUTES.map((r) => r.id)).toEqual([
      'teacher-students',
      'teacher-tests',
      'teacher-analytics',
      'teacher-report'
    ]);
    for (const route of TEACHER_ROUTES) {
      expect(route.label.length).toBeGreaterThan(0);
      expect(route.icon).toBeDefined();
      expect(route.el).toBeDefined();
    }
  });
});

describe('teacher pages in demo mode', () => {
  it('My Students lists the seeded class and adds a student', () => {
    renderPage(<TeacherStudentsPage />);
    expect(container.textContent).toContain('My Students');
    expect(container.textContent).toContain('Aarav Sharma');
    expect(container.textContent).toContain('Diya Patel');
    setInputValue(container.querySelector('input[aria-label="Student name"]'), 'New Kid');
    setInputValue(container.querySelector('input[aria-label="Grade"]'), 'Class 10-A');
    submitForm(container.querySelector('form'));
    expect(container.textContent).toContain('New Kid');
    expect(container.textContent).toContain('Student added.');
  });

  it('My Students rejects a duplicate name and removes after confirmation', () => {
    renderPage(<TeacherStudentsPage />);
    setInputValue(container.querySelector('input[aria-label="Student name"]'), 'Aarav Sharma');
    setInputValue(container.querySelector('input[aria-label="Grade"]'), 'Class 10-A');
    submitForm(container.querySelector('form'));
    expect(container.textContent).toContain('already a student');
    click(findButton('Remove'));
    expect(container.textContent).toContain('will also be removed');
    click(findButton('Yes, remove'));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(7);
    expect(container.textContent).toContain('Aarav Sharma removed.');
  });

  it('Tests & Assignments creates a test and an assignment', () => {
    renderPage(<TeacherTestsPage />);
    expect(container.textContent).toContain('Unit Test 1');
    setInputValue(container.querySelector('input[aria-label="Test name"]'), 'Unit Test 4');
    setInputValue(container.querySelector('input[aria-label="Test date"]'), '2026-12-15');
    setInputValue(container.querySelector('input[aria-label="Total marks"]'), '240');
    const forms = container.querySelectorAll('form');
    submitForm(forms[0]);
    expect(container.textContent).toContain('Unit Test 4');
    expect(container.textContent).toContain('Test created.');
    setSelectValue(container.querySelector('select[aria-label="Assigned test"]'), 'T1');
    setInputValue(container.querySelector('input[aria-label="Due date"]'), '2026-12-20');
    click(container.querySelector('input[aria-label="Assign to Aarav Sharma"]'));
    submitForm(forms[1]);
    expect(container.textContent).toContain('Assignment created.');
    expect(container.textContent).toContain('Aarav Sharma (1)');
  });

  it('Tests & Assignments refuses an assignment with no test chosen', () => {
    renderPage(<TeacherTestsPage />);
    const forms = container.querySelectorAll('form');
    submitForm(forms[1]);
    expect(container.textContent).toContain('Unknown test');
  });

  it('Class Analytics shows real class numbers and from-class-data recommendations', () => {
    renderPage(<TeacherAnalyticsPage />);
    expect(container.textContent).toContain('Class Analytics');
    expect(container.textContent).toContain('165');
    expect(container.textContent).toContain('360');
    expect(container.textContent).toContain('Algebra');
    expect(container.textContent).toContain('Teaching recommendations — from class data');
    expect(container.textContent).toContain('Not AI');
  });

  it('Student Report shows Aarav’s engine report', () => {
    renderPage(<TeacherStudentReportPage />);
    expect(container.textContent).toContain('Student Report');
    expect(container.textContent).toContain('Aarav Sharma');
    expect(container.textContent).toContain('Algebra (Mathematics)');
    expect(container.textContent).toContain('8 / 8');
    expect(container.textContent).toContain('Total recoverable');
  });

  it('Student Report shows a not-your-student error for a foreign id', () => {
    renderPage(<TeacherStudentReportPage studentId="S99" />);
    expect(container.textContent).toContain('Not your student');
    expect(container.textContent).not.toContain('Fix plan');
  });
});

describe('TeacherGate role guard (connected mode)', () => {
  async function renderGateAs(role) {
    vi.resetModules();
    vi.doMock('../src/services/supabase.js', () => ({
      isConfigured: () => true,
      getSupabaseClient: async () => null
    }));
    vi.doMock('../src/services/auth.js', () => ({
      sanitizeText: (value, maxLength) => {
        if (typeof value !== 'string') return '';
        let out = '';
        for (const ch of value) {
          const code = ch.codePointAt(0) ?? 0;
          if (code >= 0x20 && code !== 0x7f) out += ch;
        }
        return out.trim().slice(0, maxLength);
      },
      getSession: async () => ({ id: 'user-1', email: 'user@school.in' }),
      getProfile: async () => ({
        id: 'user-1',
        email: 'user@school.in',
        display_name: 'Test User',
        role,
        student_id: role === 'student' ? 'S01' : null
      }),
      onAuthStateChange: async () => () => {},
      signIn: async () => {
        throw new Error('mocked auth');
      },
      signUp: async () => {
        throw new Error('mocked auth');
      },
      signOut: async () => {}
    }));
    const { AuthProvider: FreshAuthProvider } = await import('../src/context/AuthContext.jsx');
    const { TeacherGate: FreshGate } = await import('../src/teacherRoutes.js');
    const gateContainer = document.createElement('div');
    document.body.appendChild(gateContainer);
    const gateRoot = createRoot(gateContainer);
    await act(async () => {
      gateRoot.render(
        <FreshAuthProvider>
          <FreshGate>
            <p>teacher content</p>
          </FreshGate>
        </FreshAuthProvider>
      );
    });
    // Let the mocked session/profile promises resolve (macrotask, so
    // every chained microtask in the auth init has run) and flush the
    // re-render they cause.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return { gateContainer, gateRoot };
  }

  it('a student user sees the teacher-only message, not the page', async () => {
    const { gateContainer, gateRoot } = await renderGateAs('student');
    try {
      expect(gateContainer.textContent).toContain('Teacher-only page');
      expect(gateContainer.textContent).not.toContain('teacher content');
    } finally {
      await act(async () => {
        gateRoot.unmount();
      });
      gateContainer.remove();
    }
  });

  it('a teacher user sees the page', async () => {
    const { gateContainer, gateRoot } = await renderGateAs('teacher');
    try {
      expect(gateContainer.textContent).toContain('teacher content');
      expect(gateContainer.textContent).not.toContain('Teacher-only page');
    } finally {
      await act(async () => {
        gateRoot.unmount();
      });
      gateContainer.remove();
    }
  });
});

describe('AuthPanel — student-only sign-up (connected mode)', () => {
  it('offers no teacher choice at sign-up', async () => {
    // In demo mode the whole form is disabled (no Supabase configured)
    // and React ignores clicks on disabled buttons, so this runs with
    // a configured Supabase: the form is enabled and the toggle works.
    vi.resetModules();
    vi.doMock('../src/services/supabase.js', () => ({
      isConfigured: () => true,
      getSupabaseClient: async () => null
    }));
    vi.doMock('../src/services/auth.js', () => ({
      sanitizeText: (value, maxLength) => {
        if (typeof value !== 'string') return '';
        let out = '';
        for (const ch of value) {
          const code = ch.codePointAt(0) ?? 0;
          if (code >= 0x20 && code !== 0x7f) out += ch;
        }
        return out.trim().slice(0, maxLength);
      },
      isValidEmail: (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
      validatePassword: (password) =>
        typeof password === 'string' && password.length >= 8
          ? { ok: true, message: '' }
          : { ok: false, message: 'Password must be at least 8 characters long.' },
      getSession: async () => null,
      getProfile: async () => null,
      onAuthStateChange: async () => () => {},
      signIn: async () => {
        throw new Error('mocked auth');
      },
      signUp: async () => {
        throw new Error('mocked auth');
      },
      signOut: async () => {}
    }));
    const { AuthProvider: FreshAuthProvider } = await import('../src/context/AuthContext.jsx');
    const { default: FreshAuthPanel } = await import('../src/components/AuthPanel.jsx');
    const panelContainer = document.createElement('div');
    document.body.appendChild(panelContainer);
    const panelRoot = createRoot(panelContainer);
    await act(async () => {
      panelRoot.render(
        <FreshAuthProvider>
          <FreshAuthPanel />
        </FreshAuthProvider>
      );
    });
    // Let the mocked session check resolve and flush the re-render.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    try {
      const toggle = [...panelContainer.querySelectorAll('button')].find((b) =>
        b.textContent.includes('Create an account instead')
      );
      expect(toggle, 'sign-up toggle').not.toBeUndefined();
      expect(toggle.disabled).toBe(false);
      click(toggle);
      expect(panelContainer.textContent).toContain('New accounts are created as students');
      expect(panelContainer.textContent).toContain(
        'Teacher and parent access are granted by a school admin'
      );
      expect(panelContainer.querySelector('select')).toBeNull();
      expect(panelContainer.textContent).not.toContain('I am a');
    } finally {
      await act(async () => {
        panelRoot.unmount();
      });
      panelContainer.remove();
    }
  });
});

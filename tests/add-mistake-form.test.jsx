/**
 * @file AddMistakeForm roster behaviour: the student/test pickers
 * offer the context roster (the real loaded records when connected,
 * the seeded roster in demo where context equals the seed), never
 * the seeded names in connected mode. Empty and loading rosters are
 * honest states with submit disabled, and a signed-in student is
 * locked to their own id.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AddMistakeForm from '../src/components/AddMistakeForm.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({ auth: { profile: null }, app: null }));
vi.mock('../src/context/AuthContext.jsx', () => ({ useAuth: () => mocks.auth }));
vi.mock('../src/context/AppContext.jsx', () => ({ useApp: () => mocks.app }));

const REAL_STUDENTS = [
  { id: 'uuid-student-1', name: 'Real Student One', grade: 'Class 10-A' },
  { id: 'uuid-student-2', name: 'Real Student Two', grade: 'Class 10-B' }
];
const REAL_TESTS = [
  { id: 'uuid-test-1', name: 'Real Test One', date: '2026-12-01', totalMarks: 100 },
  { id: 'uuid-test-2', name: 'Real Test Two', date: '2026-12-08', totalMarks: 100 }
];

function baseApp(overrides = {}) {
  return {
    addMistake: vi.fn(() => ({
      mistake: { id: 'M-new', type: 'careless' },
      verdict: { type: 'careless', reasons: ['Slip in execution.'], confidence: 'high' }
    })),
    editMistake: vi.fn(),
    customSubjects: [],
    customTopics: {},
    addCustomSubject: vi.fn(),
    addCustomTopic: vi.fn(),
    students: REAL_STUDENTS,
    tests: REAL_TESTS,
    connected: true,
    loading: false,
    ...overrides
  };
}

let root = null;
let container = null;

function renderForm(app, profile = null) {
  mocks.app = app;
  mocks.auth = { profile };
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<AddMistakeForm />);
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

/** The form's selects in order: student, subject, topic, test. */
function selects() {
  return container.querySelectorAll('form select');
}

function submitButton() {
  return [...container.querySelectorAll('button')].find(
    (b) => b.textContent.trim() === 'Log mistake & classify'
  );
}

describe('AddMistakeForm pickers use the context roster', () => {
  it('connected mode offers the real roster, preselects first student + latest test, and submits those ids', () => {
    const app = baseApp();
    renderForm(app);
    const [studentSelect, , , testSelect] = selects();
    expect(studentSelect.textContent).toContain('Real Student One');
    expect(studentSelect.textContent).toContain('Real Student Two');
    expect(studentSelect.textContent).not.toContain('Aarav Sharma');
    expect(testSelect.textContent).toContain('Real Test One');
    expect(testSelect.textContent).toContain('Real Test Two');
    expect(testSelect.textContent).not.toContain('Pre-Board');
    expect(studentSelect.value).toBe('uuid-student-1');
    expect(testSelect.value).toBe('uuid-test-2');
    expect(submitButton().disabled).toBe(false);

    const form = container.querySelector('form');
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(app.addMistake).toHaveBeenCalledTimes(1);
    expect(app.addMistake.mock.calls[0][0]).toMatchObject({
      studentId: 'uuid-student-1',
      testId: 'uuid-test-2',
      date: '2026-12-08'
    });
  });

  it('connected mode with an empty roster shows the honest empty state and disables submit', () => {
    renderForm(baseApp({ students: [], tests: [] }));
    expect(container.textContent).toContain(
      'No students/tests yet — ask your teacher/admin to add records'
    );
    expect(container.textContent).not.toContain('Aarav Sharma');
    expect(container.textContent).not.toContain('Pre-Board');
    expect(submitButton().disabled).toBe(true);
    const [studentSelect, , , testSelect] = selects();
    expect(studentSelect.textContent).toContain('No students yet');
    expect(testSelect.textContent).toContain('No tests yet');
  });

  it('connected loading never offers the seeded roster still sitting in context', () => {
    renderForm(
      baseApp({
        students: [{ id: 'S01', name: 'Aarav Sharma', grade: 'Class 10-A' }],
        tests: [{ id: 'T5', name: 'Pre-Board', date: '2026-11-30', totalMarks: 240 }],
        loading: true
      })
    );
    expect(container.textContent).toContain('Loading students and tests');
    expect(container.textContent).not.toContain('Aarav Sharma');
    expect(container.textContent).not.toContain('Pre-Board');
    expect(submitButton().disabled).toBe(true);
  });

  it('a signed-in student is locked to their own id in the picker', () => {
    renderForm(baseApp(), { role: 'student', student_id: 'uuid-student-2' });
    const [studentSelect] = selects();
    expect(studentSelect.textContent).toContain('Real Student Two');
    expect(studentSelect.textContent).not.toContain('Real Student One');
    expect(studentSelect.value).toBe('uuid-student-2');
    expect(studentSelect.disabled).toBe(true);
    expect(submitButton().disabled).toBe(false);
  });

  it('demo mode offers the context roster as-is (context equals the seed there)', () => {
    renderForm(
      baseApp({
        connected: false,
        students: [{ id: 'S01', name: 'Aarav Sharma', grade: 'Class 10-A' }],
        tests: [{ id: 'T5', name: 'Pre-Board', date: '2026-11-30', totalMarks: 240 }]
      })
    );
    const [studentSelect, , , testSelect] = selects();
    expect(studentSelect.value).toBe('S01');
    expect(testSelect.value).toBe('T5');
    expect(submitButton().disabled).toBe(false);
  });
});

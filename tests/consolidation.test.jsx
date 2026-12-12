import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import App from '../src/App.jsx';

// Consolidation tests: the wiring this pass added — teacher routes in
// App.jsx, teacher-managed students/tests/assignments in AppContext,
// and the TeacherStudents/TeacherTests pages reading them from
// context instead of page-local state.
//
// The key property under test: a student added on the Teacher page
// appears on Dashboard and Compare (the known demo-mode gap), and a
// test added on the Teacher page can be assigned from the same page.
// Tests enter as the demo teacher preview (the login gate requires a
// sign-in); the student-blocked case is covered by the TeacherGate
// role guard unit tests in tests/teacher.test.jsx and
// tests/demo-auth.test.jsx.

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renderApp(hash) {
  window.location.hash = hash;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<App />);
    await sleep(0);
  });
  // The login gate requires a sign-in: teacher-page tests enter as the
  // demo teacher preview, typing the credentials into the demo form.
  const form = [...container.querySelectorAll('form')].find((f) =>
    f.textContent.includes('Sign in (demo)')
  );
  expect(form, 'demo login form').not.toBeUndefined();
  const [username, password] = form.querySelectorAll('input');
  setInputValue(username, 'teacher');
  setInputValue(password, '0000');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await sleep(0);
  });
  return container;
}

async function goTo(hash) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new Event('hashchange'));
    await sleep(0);
  });
}

/** Poll until the container shows `text` (lazy teacher pages load async). */
async function waitForText(text, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (container.textContent.includes(text)) return;
    await act(async () => {
      await sleep(25);
    });
  }
  expect(container.textContent).toContain(text);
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
  window.location.hash = '';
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

describe('consolidation — teacher routes wired into App', () => {
  it('sidebar groups the teacher pages under a Teacher label', async () => {
    await renderApp('#/dashboard');
    const nav = container.querySelector('nav[aria-label="Pages"]');
    expect(nav).not.toBeNull();
    expect(nav.textContent).toContain('Teacher');
    for (const label of [
      'My Students',
      'Tests & Assignments',
      'Class Analytics',
      'Student Report'
    ]) {
      const link = [...nav.querySelectorAll('a')].find((a) => a.textContent.trim() === label);
      expect(link, `sidebar link "${label}"`).not.toBeUndefined();
    }
    // Teacher group comes after the core pages.
    expect(nav.textContent.indexOf('Teacher')).toBeGreaterThan(
      nav.textContent.indexOf('Dashboard')
    );
  });

  it('every teacher route renders in demo mode with the demo-teacher note', async () => {
    await renderApp('#/teacher-students');
    await waitForText('My Students');
    expect(container.textContent).toContain('Demo mode — teacher view of seeded class');
    await goTo('#/teacher-tests');
    await waitForText('Tests & Assignments');
    expect(container.textContent).toContain('Demo mode — teacher view of seeded class');
    await goTo('#/teacher-analytics');
    await waitForText('Class Analytics');
    await goTo('#/teacher-report');
    await waitForText('Student Report');
  });

  it('a student added on the Teacher page appears on Dashboard and Compare', async () => {
    await renderApp('#/teacher-students');
    await waitForText('My Students');
    setInputValue(container.querySelector('input[aria-label="Student name"]'), 'New Kid');
    setInputValue(container.querySelector('input[aria-label="Grade"]'), 'Class 10-A');
    submitForm(container.querySelector('main form'));
    expect(container.textContent).toContain('Student added.');
    expect(container.textContent).toContain('New Kid');

    // Dashboard: the teacher dashboard lists the class, now 9
    // assigned students (was 8 seeded), including the new student.
    await goTo('#/dashboard');
    await waitForText('Teacher Dashboard');
    expect(container.textContent).toContain('9 assigned students');
    expect(container.textContent).toContain('New Kid');

    // Compare: the new student is in the student picker (context
    // roster, not the seeded list).
    await goTo('#/compare');
    // Compare is lazy-loaded; 'Compare' alone matches the sidebar link
    // immediately, so wait for page-only content.
    await waitForText('9 students');
    expect(container.textContent).toContain('New Kid (');
    expect(container.textContent).toContain('9 students');
  });

  it('a test added on the Teacher page can be assigned from the same page', async () => {
    await renderApp('#/teacher-tests');
    await waitForText('Tests & Assignments');
    setInputValue(container.querySelector('input[aria-label="Test name"]'), 'Unit Test 9');
    setInputValue(container.querySelector('input[aria-label="Test date"]'), '2026-12-20');
    setInputValue(container.querySelector('input[aria-label="Total marks"]'), '240');
    const forms = container.querySelectorAll('main form');
    submitForm(forms[0]);
    expect(container.textContent).toContain('Unit Test 9');
    expect(container.textContent).toContain('Test created.');

    // The new test is in the assignment picker (context test list).
    const select = container.querySelector('select[aria-label="Assigned test"]');
    const option = [...select.options].find((o) => o.textContent === 'Unit Test 9');
    expect(option, 'Unit Test 9 option').not.toBeUndefined();
    setSelectValue(select, option.value);
    setInputValue(container.querySelector('input[aria-label="Due date"]'), '2026-12-22');
    click(container.querySelector('input[aria-label="Assign to Aarav Sharma"]'));
    submitForm(forms[1]);
    expect(container.textContent).toContain('Assignment created.');
    expect(container.textContent).toContain('Aarav Sharma (1)');
  });

  it('removing a teacher-added student removes them from Compare too', async () => {
    await renderApp('#/teacher-students');
    await waitForText('My Students');
    setInputValue(container.querySelector('input[aria-label="Student name"]'), 'New Kid');
    setInputValue(container.querySelector('input[aria-label="Grade"]'), 'Class 10-A');
    submitForm(container.querySelector('main form'));
    expect(container.textContent).toContain('New Kid');

    const row = [...container.querySelectorAll('tbody tr')].find((tr) =>
      tr.textContent.includes('New Kid')
    );
    expect(row, 'New Kid row').not.toBeUndefined();
    click(row.querySelector('button'));
    const yesButton = [...container.querySelectorAll('button')].find(
      (b) => b.textContent.trim() === 'Yes, remove'
    );
    expect(yesButton, '"Yes, remove" button').not.toBeUndefined();
    click(yesButton);
    expect(container.textContent).toContain('New Kid removed.');
    expect(container.textContent).not.toContain('New Kid (');

    await goTo('#/compare');
    // Lazy page: wait for page-only content before the negative check,
    // so it cannot pass vacuously while the chunk loads.
    await waitForText('8 students');
    expect(container.textContent).not.toContain('New Kid (');
  });
});

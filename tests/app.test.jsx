import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import App from '../src/App.jsx';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;

function setInputValue(el, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/**
 * Sign in through the login gate as the demo student, the way a real
 * user does: type the demo username + password and submit the form.
 * No session is restored on load, so tests must sign in every time.
 */
async function signInAsDemoStudent(el) {
  const form = [...el.querySelectorAll('form')].find((f) =>
    f.textContent.includes('Sign in (demo)')
  );
  expect(form, 'demo login form').not.toBeUndefined();
  const [username, password] = form.querySelectorAll('input');
  setInputValue(username, '123456789');
  setInputValue(password, '0000');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(el.textContent).toContain('Signed in as 123456789');
}

/** Same demo form, but the demo teacher preview (username `teacher`). */
async function signInAsDemoTeacher(el) {
  const form = [...el.querySelectorAll('form')].find((f) =>
    f.textContent.includes('Sign in (demo)')
  );
  expect(form, 'demo login form').not.toBeUndefined();
  const [username, password] = form.querySelectorAll('input');
  setInputValue(username, 'teacher');
  setInputValue(password, '0000');
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(el.textContent).toContain('Signed in as teacher');
}

async function renderApp(hash = '#/dashboard', signIn = signInAsDemoStudent) {
  window.location.hash = hash;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<App />);
  });
  await signIn(container);
  return container;
}

/** Lazy pages resolve after sign-in; poll until the text appears. */
async function waitForText(el, text, timeoutMs = 5000) {
  const start = Date.now();
  while (!el.textContent.includes(text)) {
    if (Date.now() - start > timeoutMs) break;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  }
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
  localStorage.removeItem('elite-force-demo-session');
});

describe('App smoke', () => {
  it('renders the student dashboard with only the demo student’s own totals', async () => {
    const el = await renderApp('#/dashboard');
    expect(el.textContent).toContain('Elite Force');
    expect(el.textContent).toContain('My Dashboard');
    expect(el.textContent).toContain('Aarav Sharma');
    // S01's own numbers from the log (not the class totals).
    expect(el.textContent).toContain('30');
    expect(el.textContent).toContain('73');
    expect(el.textContent).not.toContain('Diya Patel');
  });

  it('renders the class overview (teacher-only) with the class totals', async () => {
    const el = await renderApp('#/class', signInAsDemoTeacher);
    await waitForText(el, 'Most marks lost');
    expect(el.textContent).toContain('Elite Force');
    expect(el.textContent).toContain('Dashboard');
    expect(el.textContent).toContain('165');
    expect(el.textContent).toContain('360');
  });

  it('shows the teacher-only message when a student opens the class overview', async () => {
    const el = await renderApp('#/class');
    expect(el.textContent).toContain('Teacher-only page');
  });

  it('hash routing renders each page heading', async () => {
    const cases = [
      ['#/profile', 'Error Profile'],
      ['#/patterns', 'Patterns & Trends'],
      ['#/fix-plan', 'Fix Plan'],
      ['#/compare', 'Compare'],
      ['#/simulation', 'Simulation'],
      ['#/audit', 'Audit Trail']
    ];
    for (const [hash, heading] of cases) {
      const el = await renderApp(hash);
      expect(el.textContent).toContain(heading);
      act(() => root.unmount());
      container.remove();
      root = null;
      container = null;
    }
  });

  it('the audit page shows an intact chain', async () => {
    const el = await renderApp('#/audit');
    // AuditTrail is lazy-loaded; wait for its content instead of racing it.
    await waitForText(el, 'INTACT');
    expect(el.textContent).toContain('Verify chain');
  });

  it('logging a mistake updates the class overview count', async () => {
    const el = await renderApp('#/class', signInAsDemoTeacher);
    await waitForText(el, 'Log mistake');
    const before = el.textContent;
    expect(before).toContain('165');
    const form = [...el.querySelectorAll('form')].find((f) =>
      f.textContent.includes('Log mistake')
    );
    expect(form).not.toBeUndefined();
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(el.textContent).toContain('166');
    expect(el.textContent).toContain('Logged as M-166');
  });
});

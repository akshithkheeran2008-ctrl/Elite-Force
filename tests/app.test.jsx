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

async function renderApp(hash = '#/dashboard') {
  window.location.hash = hash;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<App />);
  });
  await signInAsDemoStudent(container);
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
  window.location.hash = '';
  localStorage.removeItem('elite-force-demo-session');
});

describe('App smoke', () => {
  it('renders the dashboard with the class totals', async () => {
    const el = await renderApp('#/dashboard');
    expect(el.textContent).toContain('Elite Force');
    expect(el.textContent).toContain('Dashboard');
    expect(el.textContent).toContain('165');
    expect(el.textContent).toContain('360');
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
    expect(el.textContent).toContain('INTACT');
    expect(el.textContent).toContain('Verify chain');
  });

  it('logging a mistake updates the dashboard count', async () => {
    const el = await renderApp('#/dashboard');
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

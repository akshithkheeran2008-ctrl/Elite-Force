import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import App from '../src/App.jsx';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;

function renderApp(hash = '#/dashboard') {
  // The login gate requires a sign-in: tests enter as the demo student.
  localStorage.setItem('elite-force-demo-session', 'student');
  window.location.hash = hash;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<App />);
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
  window.location.hash = '';
  localStorage.removeItem('elite-force-demo-session');
});

describe('App smoke', () => {
  it('renders the dashboard with the class totals', () => {
    const el = renderApp('#/dashboard');
    expect(el.textContent).toContain('Elite Force');
    expect(el.textContent).toContain('Dashboard');
    expect(el.textContent).toContain('165');
    expect(el.textContent).toContain('360');
  });

  it('hash routing renders each page heading', () => {
    const cases = [
      ['#/profile', 'Error Profile'],
      ['#/patterns', 'Patterns & Trends'],
      ['#/fix-plan', 'Fix Plan'],
      ['#/compare', 'Compare'],
      ['#/simulation', 'Simulation'],
      ['#/audit', 'Audit Trail']
    ];
    for (const [hash, heading] of cases) {
      const el = renderApp(hash);
      expect(el.textContent).toContain(heading);
      act(() => root.unmount());
      container.remove();
      root = null;
      container = null;
    }
  });

  it('the audit page shows an intact chain', () => {
    const el = renderApp('#/audit');
    expect(el.textContent).toContain('INTACT');
    expect(el.textContent).toContain('Verify chain');
  });

  it('logging a mistake updates the dashboard count', () => {
    const el = renderApp('#/dashboard');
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

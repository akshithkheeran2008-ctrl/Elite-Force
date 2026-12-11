import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import App from '../src/App.jsx';
import { AppProvider, useApp } from '../src/context/AppContext.jsx';
import { analyseAll } from '../src/services/index.js';
import {
  demoRecords,
  isSupabaseConfigured,
  loadRecords,
  makeConnectedCode,
  mapMistakeRow,
  validateMistakeInput
} from '../src/services/store.js';
import { STUDENTS, TESTS } from '../src/data/index.js';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const VALID_FORM = {
  studentId: 'S01',
  subject: 'Mathematics',
  testId: 'T5',
  date: '2026-11-30',
  topic: 'Algebra',
  question: 'Q1',
  marksLost: 2,
  timeTakenSec: 120,
  rushed: false,
  misread: false,
  knewConcept: true,
  slip: true,
  detail: ''
};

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
  window.location.hash = '';
});

describe('isSupabaseConfigured (pure env helper)', () => {
  it('is false with no env vars', () => {
    expect(isSupabaseConfigured({})).toBe(false);
  });

  it('is false when the key is missing', () => {
    expect(isSupabaseConfigured({ VITE_SUPABASE_URL: 'https://abc.supabase.co' })).toBe(false);
  });

  it('is false for a non-Supabase URL', () => {
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://example.com',
        VITE_SUPABASE_ANON_KEY: 'key'
      })
    ).toBe(false);
  });

  it('is false for a plain http Supabase URL', () => {
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'http://abc.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'key'
      })
    ).toBe(false);
  });

  it('is true for a Supabase project URL plus key', () => {
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://abcdefghijklm.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'some-anon-key'
      })
    ).toBe(true);
  });

  it('accepts a trailing slash on the URL', () => {
    expect(
      isSupabaseConfigured({
        VITE_SUPABASE_URL: 'https://abc.supabase.co/',
        VITE_SUPABASE_ANON_KEY: 'key'
      })
    ).toBe(true);
  });
});

describe('store demo-mode path', () => {
  it('demoRecords returns the seeded dataset with exact counts', () => {
    const records = demoRecords();
    expect(records.students).toHaveLength(8);
    expect(records.tests).toHaveLength(5);
    expect(records.mistakes).toHaveLength(165);
    expect(records.mistakes.reduce((s, m) => s + m.marksLost, 0)).toBe(360);
  });

  it('loadRecords returns the seeded dataset when unconfigured', async () => {
    const records = await loadRecords();
    expect(records.mistakes).toHaveLength(165);
    const analysis = analyseAll(records.mistakes, records.students);
    expect(analysis.kpis.totalMarksLost).toBe(360);
    const aarav = analysis.profiles.find((p) => p.studentId === 'S01');
    expect(aarav.totalMistakes).toBe(30);
    expect(aarav.totalMarksLost).toBe(73);
  });

  it('mapMistakeRow maps a database row to the app shape', () => {
    const mapped = mapMistakeRow({
      code: 'M-ABCDEF12',
      student_id: 'uuid-student',
      test_id: 'uuid-test',
      subject: 'Mathematics',
      topic: 'Algebra',
      question: 'Q3',
      marks_lost: 3,
      time_taken_sec: 150,
      time_allocated_sec: 180,
      rushed: false,
      misread: false,
      knew_concept: false,
      slip: false,
      detail: 'Used the wrong formula',
      type: 'conceptual',
      created_at: '2026-12-01T10:00:00.000Z'
    });
    expect(mapped.id).toBe('M-ABCDEF12');
    expect(mapped.studentId).toBe('uuid-student');
    expect(mapped.date).toBe('2026-12-01');
    expect(mapped.knewConcept).toBe(false);
    expect(mapped.type).toBe('conceptual');
  });

  it('makeConnectedCode produces unique M- prefixed codes', () => {
    const a = makeConnectedCode();
    const b = makeConnectedCode();
    expect(a).toMatch(/^M-[0-9A-F]{8}$/);
    expect(a).not.toBe(b);
  });
});

describe('validateMistakeInput', () => {
  it('passes the default form unchanged', () => {
    expect(validateMistakeInput(VALID_FORM, STUDENTS, TESTS)).toEqual(VALID_FORM);
  });

  it('rejects an unknown student', () => {
    expect(() =>
      validateMistakeInput({ ...VALID_FORM, studentId: 'S99' }, STUDENTS, TESTS)
    ).toThrow(/Unknown student/);
  });

  it('rejects an unknown subject', () => {
    expect(() =>
      validateMistakeInput({ ...VALID_FORM, subject: 'Astrology' }, STUDENTS, TESTS)
    ).toThrow(/Unknown subject/);
  });

  it('rejects an unknown test', () => {
    expect(() => validateMistakeInput({ ...VALID_FORM, testId: 'T9' }, STUDENTS, TESTS)).toThrow(
      /Unknown test/
    );
  });

  it('rejects a topic that does not belong to the subject', () => {
    expect(() =>
      validateMistakeInput({ ...VALID_FORM, topic: 'Heredity' }, STUDENTS, TESTS)
    ).toThrow(/Unknown topic/);
  });

  it('rejects marksLost outside 1..10, including NaN', () => {
    for (const marksLost of [0, 11, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => validateMistakeInput({ ...VALID_FORM, marksLost }, STUDENTS, TESTS)).toThrow(
        /Marks lost/
      );
    }
  });

  it('rejects timeTakenSec outside 5..180, including NaN', () => {
    for (const timeTakenSec of [4, 181, Number.NaN]) {
      expect(() => validateMistakeInput({ ...VALID_FORM, timeTakenSec }, STUDENTS, TESTS)).toThrow(
        /Time taken/
      );
    }
  });
});

describe('migration SQL sanity', () => {
  // Vitest runs from the repo root, so read the migration from there
  // (import.meta.url is not a file: URL under vite-node).
  const sql = readFileSync(
    join(process.cwd(), 'supabase', 'migrations', '001_init.sql'),
    'utf8'
  ).toLowerCase();

  it('enables row level security on every table', () => {
    for (const table of ['profiles', 'students', 'tests', 'mistakes', 'performance_records']) {
      expect(sql).toContain(`alter table public.${table} enable row level security`);
    }
  });

  it('has at least one policy per table', () => {
    for (const table of ['profiles', 'students', 'tests', 'mistakes', 'performance_records']) {
      expect(sql).toContain(`on public.${table}`);
    }
    const policyCount = (sql.match(/create policy/g) ?? []).length;
    expect(policyCount).toBeGreaterThanOrEqual(5);
  });

  it('creates the profiles row with a trigger on auth.users insert', () => {
    expect(sql).toContain('handle_new_user');
    expect(sql).toContain('on_auth_user_created');
  });
});

describe('AppProvider unconfigured', () => {
  it('serves the seeded data with demo numbers and no loading state', () => {
    let captured = null;
    function Probe() {
      captured = useApp();
      return null;
    }
    renderInto(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    expect(captured.connected).toBe(false);
    expect(captured.loading).toBe(false);
    expect(captured.loadError).toBeNull();
    expect(captured.mistakes).toHaveLength(165);
    expect(captured.kpis.totalMarksLost).toBe(360);
  });

  it('rejects an invalid addMistake without changing the log', () => {
    let captured = null;
    function Probe() {
      captured = useApp();
      return null;
    }
    renderInto(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    expect(() => {
      act(() => {
        captured.addMistake({ ...VALID_FORM, studentId: 'S99' });
      });
    }).toThrow(/Unknown student/);
    expect(captured.mistakes).toHaveLength(165);
  });

  it('the full app mounts the Account panel in demo mode', async () => {
    // The login gate requires a sign-in: type the demo login and submit.
    const el = renderInto(<App />);
    const form = [...el.querySelectorAll('form')].find((f) =>
      f.textContent.includes('Sign in (demo)')
    );
    expect(form, 'demo login form').not.toBeUndefined();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    const [username, password] = form.querySelectorAll('input');
    act(() => {
      setter.call(username, '123456789');
      username.dispatchEvent(new Event('input', { bubbles: true }));
      setter.call(password, '0000');
      password.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(el.textContent).toContain('Account');
    expect(el.textContent).toContain('Demo mode');
    expect(el.textContent).toContain('165');
  });
});

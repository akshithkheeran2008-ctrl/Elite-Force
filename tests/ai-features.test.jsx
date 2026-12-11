import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { MISTAKES } from '../src/data/index.js';
import { analyseAll, errorProfile } from '../src/services/index.js';
import { NO_HISTORY_TEXT } from '../src/services/aiPrompts.js';
import {
  buildMistakeProfileSummary,
  buildTutorHistorySummary,
  parseStudyPlanDays,
  validateStudyPlanInputs
} from '../src/components/ai/aiHelpers.js';
import {
  buildStudyPlanRow,
  clearDemoStudyPlans,
  loadStudyPlans,
  saveStudyPlan
} from '../src/services/studyPlans.js';
import { AppProvider } from '../src/context/AppContext.jsx';
import AiSolverPage from '../src/pages/AiSolver.jsx';
import AiTutorPage from '../src/pages/AiTutor.jsx';
import AiStudyPlannerPage from '../src/pages/AiStudyPlanner.jsx';
import ErrorProfilePage from '../src/pages/ErrorProfile.jsx';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;

function renderWithProvider(ui) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(<AppProvider>{ui}</AppProvider>);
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  clearDemoStudyPlans();
});

beforeEach(() => {
  clearDemoStudyPlans();
});

/** Let pending promises / React updates settle. */
async function flush(times = 6) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

/** @param {unknown} status @param {unknown} body */
function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** @param {string} [text] */
function aiSuccess(text = '## Answer\nThe answer is 4.\n\n## Steps\nStep one.\n\n## Check yourself\nTry another.') {
  return jsonResponse(200, { ok: true, text, model: 'nvidia/nemotron-3.5-bolt-e4b' });
}

function aiNotConfigured() {
  return jsonResponse(503, { ok: false, code: 'AI_NOT_CONFIGURED', message: 'AI is not set up yet.' });
}

/** Set a form field the way React listens for it. */
function setField(el, value) {
  const proto =
    el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function click(el) {
  act(() => {
    el.click();
  });
}

/** Find a button by its exact visible text. */
function findButton(el, text) {
  const btn = [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  expect(btn).toBeDefined();
  return btn;
}

function localDateString(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function tomorrowString() {
  // Local date, NOT toISOString (UTC): the validator compares
  // against the local date, so a UTC "tomorrow" is today in IST
  // between midnight and 05:30 and the test fails by timezone.
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return localDateString(d);
}

function yesterdayString() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return localDateString(d);
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe('buildTutorHistorySummary', () => {
  it('builds a factual summary from real data (Aarav: 30 mistakes, 73 marks)', () => {
    const { mistakes } = analyseAll(MISTAKES);
    const profile = errorProfile(mistakes, 'S01');
    const summary = buildTutorHistorySummary({
      mistakes,
      profile,
      studentName: 'Aarav Sharma'
    });
    expect(summary).toContain('Aarav Sharma (S01)');
    expect(summary).toContain('Mistakes recorded: 30');
    expect(summary).toContain('Marks lost: 73');
    expect(summary).toContain('Algebra');
    expect(summary).toContain('Most recent mistakes:');
    // Exactly 3 recent mistakes are listed.
    expect(summary.split('Most recent mistakes:')[1].trim().split('\n').length).toBe(3);
  });

  it('says "no recorded history" for a student with no mistakes — never invents one', () => {
    const profile = errorProfile([], 'S01');
    const summary = buildTutorHistorySummary({ mistakes: [], profile, studentName: 'Aarav Sharma' });
    expect(summary).toBe(NO_HISTORY_TEXT);
    expect(summary).not.toContain('Algebra');
  });

  it('buildMistakeProfileSummary reports real counts and the real top topic', () => {
    const { mistakes } = analyseAll(MISTAKES);
    const profile = errorProfile(mistakes, 'S01');
    const summary = buildMistakeProfileSummary(profile);
    expect(summary).toContain('Mistakes recorded: 30');
    expect(summary).toContain('Marks lost: 73');
    expect(summary).toContain('Algebra');
  });
});

describe('validateStudyPlanInputs', () => {
  it('accepts a future exam date, in-range hours and a subject', () => {
    expect(
      validateStudyPlanInputs({ examDate: tomorrowString(), hoursPerDay: 2, subjects: ['Mathematics'] })
    ).toEqual({ ok: true, errors: [] });
  });

  it('rejects a past exam date', () => {
    const result = validateStudyPlanInputs({
      examDate: yesterdayString(),
      hoursPerDay: 2,
      subjects: ['Mathematics']
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toContain('future');
  });

  it('rejects today as the exam date (not a future date)', () => {
    const today = new Date().toISOString().slice(0, 10);
    const result = validateStudyPlanInputs({
      examDate: today,
      hoursPerDay: 2,
      subjects: ['Mathematics']
    });
    expect(result.ok).toBe(false);
  });

  it('rejects hours below 0.5 and above 12', () => {
    for (const hours of [0, 0.25, 12.5, 24]) {
      const result = validateStudyPlanInputs({
        examDate: tomorrowString(),
        hoursPerDay: hours,
        subjects: ['Mathematics']
      });
      expect(result.ok).toBe(false);
    }
    expect(
      validateStudyPlanInputs({ examDate: tomorrowString(), hoursPerDay: 0.5, subjects: ['Mathematics'] })
        .ok
    ).toBe(true);
    expect(
      validateStudyPlanInputs({ examDate: tomorrowString(), hoursPerDay: 12, subjects: ['Mathematics'] })
        .ok
    ).toBe(true);
  });

  it('rejects an empty subject list', () => {
    const result = validateStudyPlanInputs({
      examDate: tomorrowString(),
      hoursPerDay: 2,
      subjects: []
    });
    expect(result.ok).toBe(false);
  });
});

describe('parseStudyPlanDays', () => {
  it('parses ## Day sections into titled day lists', () => {
    const days = parseStudyPlanDays(
      '## Day 1\n- Revise Algebra (1h)\n- Practise questions (1h)\n## Day 2\n- Revise Geometry (2h)\n## Exam eve\n- Light revision only'
    );
    expect(days.map((d) => d.title)).toEqual(['Day 1', 'Day 2', 'Exam eve']);
    expect(days[0].lines).toEqual(['Revise Algebra (1h)', 'Practise questions (1h)']);
    expect(days[2].lines).toEqual(['Light revision only']);
  });

  it('keeps unformatted text as one Plan section instead of dropping it', () => {
    const days = parseStudyPlanDays('Revise Algebra for 2 hours.\nPractise questions.');
    expect(days).toHaveLength(1);
    expect(days[0].title).toBe('Plan');
    expect(days[0].lines).toHaveLength(2);
  });
});

describe('studyPlans (demo persistence)', () => {
  it('saves and loads a plan in memory when there is no client', async () => {
    const saved = await saveStudyPlan(null, {
      userId: 'demo',
      studentId: 'S01',
      examDate: tomorrowString(),
      hoursPerDay: 2,
      planJson: { text: '## Day 1\n- Algebra' }
    });
    expect(saved.ok).toBe(true);
    expect(saved.demo).toBe(true);
    const loaded = await loadStudyPlans(null, 'demo');
    expect(loaded.ok).toBe(true);
    expect(loaded.plans).toHaveLength(1);
    expect(loaded.plans[0].studentId).toBe('S01');
    expect(loaded.plans[0].examDate).toBe(tomorrowString());
  });

  it('buildStudyPlanRow rejects a missing user', () => {
    expect(
      buildStudyPlanRow({ userId: '', studentId: 'S01', examDate: '2027-01-01', hoursPerDay: 2, planJson: {} })
    ).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// AI Question Solver
// ---------------------------------------------------------------------------

describe('AI Question Solver', () => {
  it('shows a labelled AI answer on success', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => aiSuccess()));
    const el = renderWithProvider(<AiSolverPage />);
    const textarea = el.querySelector('textarea');
    setField(textarea, 'Solve 2x + 6 = 14');
    click(findButton(el, 'Solve it'));
    await flush();
    expect(el.textContent).toContain('AI-generated');
    expect(el.textContent).toContain('The answer is 4.');
    expect(el.textContent).toContain('Step one.');
  });

  it('shows the honest not-configured state on 503 and NO fake answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => aiNotConfigured()));
    const el = renderWithProvider(<AiSolverPage />);
    const textarea = el.querySelector('textarea');
    setField(textarea, 'Solve 2x + 6 = 14');
    click(findButton(el, 'Solve it'));
    await flush();
    expect(el.textContent).toContain('AI is not set up yet');
    expect(el.textContent).not.toContain('The answer is 4.');
  });

  it('regenerate re-calls the backend and follow-up appends to the thread', async () => {
    const fetchMock = vi.fn(async () => aiSuccess());
    vi.stubGlobal('fetch', fetchMock);
    const el = renderWithProvider(<AiSolverPage />);
    const textarea = el.querySelector('textarea');
    setField(textarea, 'First question');
    click(findButton(el, 'Solve it'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(el.textContent).toContain('First question');

    // Regenerate the same question.
    click(findButton(el, 'Regenerate'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Follow-up in the same thread.
    setField(textarea, 'Second question');
    click(findButton(el, 'Ask follow-up'));
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(el.textContent).toContain('First question');
    expect(el.textContent).toContain('Second question');
    // The follow-up prompt carries the earlier Q&A as context.
    const lastBody = JSON.parse(fetchMock.mock.calls[2][1].body);
    expect(lastBody.input).toContain('First question');
    expect(lastBody.input).toContain('Second question');
  });
});

// ---------------------------------------------------------------------------
// Personal AI Tutor
// ---------------------------------------------------------------------------

describe('Personal AI Tutor', () => {
  it('grounds the tutor in the selected student real history', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => aiSuccess('## Quick answer\nWork on Algebra first.')));
    const el = renderWithProvider(<AiTutorPage />);
    // Real revise list from Aarav's data.
    expect(el.textContent).toContain('Concepts to revise');
    expect(el.textContent).toContain('Algebra');
    expect(el.textContent).toContain('30 mistakes');
    expect(el.textContent).toContain('73 marks lost');
    const textarea = el.querySelector('textarea');
    setField(textarea, 'Why do I keep losing marks in Algebra?');
    click(findButton(el, 'Ask tutor'));
    await flush();
    expect(el.textContent).toContain('AI-generated');
    expect(el.textContent).toContain('Work on Algebra first.');
    // The prompt sent carries the real history summary.
    const fetchMock = globalThis.fetch;
    expect(fetchMock).toHaveBeenCalled();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.input).toContain('Mistakes recorded: 30');
    expect(body.input).toContain('Marks lost: 73');
  });

  it('shows the honest not-configured state and no fake answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => aiNotConfigured()));
    const el = renderWithProvider(<AiTutorPage />);
    const textarea = el.querySelector('textarea');
    setField(textarea, 'Why do I keep losing marks?');
    click(findButton(el, 'Ask tutor'));
    await flush();
    expect(el.textContent).toContain('AI is not set up yet');
    expect(el.textContent).not.toContain('Work on Algebra first.');
  });
});

// ---------------------------------------------------------------------------
// AI Study Planner
// ---------------------------------------------------------------------------

describe('AI Study Planner', () => {
  it('rejects a past exam date without calling the AI', async () => {
    const fetchMock = vi.fn(async () => aiSuccess());
    vi.stubGlobal('fetch', fetchMock);
    const el = renderWithProvider(<AiStudyPlannerPage />);
    const dateInput = el.querySelector('input[type="date"]');
    setField(dateInput, yesterdayString());
    click(findButton(el, 'Generate plan'));
    await flush(3);
    expect(el.textContent).toContain('future');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('generates a checkable day-by-day plan from real weak topics', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => aiSuccess('## Day 1\n- Revise Algebra (1h)\n- Practise (1h)\n## Day 2\n- Revise Geometry (2h)')));
    const el = renderWithProvider(<AiStudyPlannerPage />);
    // Weak topics prefilled from Aarav's real weakest topics.
    const weakInput = [...el.querySelectorAll('input[type="text"]')].find((i) =>
      i.placeholder.includes('Algebra')
    );
    expect(weakInput.value).toContain('Algebra');
    const dateInput = el.querySelector('input[type="date"]');
    setField(dateInput, tomorrowString());
    click(findButton(el, 'Generate plan'));
    await flush();
    expect(el.textContent).toContain('AI-generated');
    expect(el.textContent).toContain('Day 1');
    expect(el.textContent).toContain('Revise Algebra (1h)');
    expect(el.textContent).toContain('Day 2');
    // Tasks are checkable.
    const checkbox = [...el.querySelectorAll('input[type="checkbox"]')].find((c) =>
      c.getAttribute('aria-label')?.includes('Revise Algebra')
    );
    expect(checkbox).toBeDefined();
    click(checkbox);
    expect(el.textContent).toContain('1 task completed.');
    // Re-plan appears once a plan exists.
    expect([...el.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Re-plan')).toBe(true);
  });

  it('shows the honest not-configured state and no fake plan', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => aiNotConfigured()));
    const el = renderWithProvider(<AiStudyPlannerPage />);
    const dateInput = el.querySelector('input[type="date"]');
    setField(dateInput, tomorrowString());
    click(findButton(el, 'Generate plan'));
    await flush();
    expect(el.textContent).toContain('AI is not set up yet');
    expect(el.textContent).not.toContain('Day 1');
  });
});

// ---------------------------------------------------------------------------
// AI Mistake Analyzer (Error Profile section)
// ---------------------------------------------------------------------------

describe('AI Mistake Analyzer', () => {
  it('analyses the selected real mistake, labels the AI answer, and shows verified analytics', async () => {
    const fetchMock = vi.fn(async () =>
      aiSuccess('## What went wrong\nYou expanded wrong.\n\n## Why it probably happened\nConcept gap.\n\n## Fix it in 3 steps\nStep one.\n\n## Practise next\nMore Algebra.')
    );
    vi.stubGlobal('fetch', fetchMock);
    const el = renderWithProvider(<ErrorProfilePage />);
    const selects = el.querySelectorAll('select');
    // Second select is the analyzer's mistake picker.
    const picker = selects[1];
    const option = [...picker.options].find((o) => o.value !== '');
    expect(option).toBeDefined();
    setField(picker, option.value);
    click(findButton(el, 'Analyse with AI'));
    await flush();
    expect(el.textContent).toContain('AI-generated');
    expect(el.textContent).toContain('You expanded wrong.');
    expect(el.textContent).toContain('Verified analytics');
    expect(el.textContent).toContain('Engine verdict');
    // The prompt sent carries the real mistake facts.
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.input).toContain('Algebra');
  });

  it('shows the honest not-configured state and no fake analysis', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => aiNotConfigured()));
    const el = renderWithProvider(<ErrorProfilePage />);
    const picker = el.querySelectorAll('select')[1];
    const option = [...picker.options].find((o) => o.value !== '');
    setField(picker, option.value);
    click(findButton(el, 'Analyse with AI'));
    await flush();
    expect(el.textContent).toContain('AI is not set up yet');
    expect(el.textContent).not.toContain('You expanded wrong.');
  });
});

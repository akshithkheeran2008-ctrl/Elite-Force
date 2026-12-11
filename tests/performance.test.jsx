import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, vi } from 'vitest';
import { MISTAKES, STUDENTS, TESTS } from '../src/data/index.js';
import { analyseAll } from '../src/services/index.js';
import Dashboard from '../src/pages/Dashboard.jsx';
import PatternsPage from '../src/pages/Patterns.jsx';
import SimulationPage from '../src/pages/Simulation.jsx';

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// The pages read the log through useApp; swap the whole context value per
// test so a modified log can be rendered without touching the real store.
const holder = vi.hoisted(() => ({ value: null }));
vi.mock('../src/context/AppContext.jsx', () => ({
  useApp: () => holder.value
}));

/** @param {Object[]} mistakes raw (unclassified) mistakes */
function makeValue(mistakes, selectedStudent = 'S01') {
  const analysis = analyseAll(mistakes);
  return {
    ...analysis,
    students: STUDENTS,
    tests: TESTS,
    connected: false,
    loading: false,
    loadError: null,
    selectedStudent,
    setSelectedStudent: () => {},
    customSubjects: [],
    customTopics: {},
    addCustomSubject: () => {},
    addCustomTopic: () => {},
    isOwnMistake: () => false,
    editMistake: () => {},
    deleteMistake: () => {},
    addMistake: () => ({
      mistake: null,
      verdict: { type: 'careless', reasons: [], confidence: 'high' }
    })
  };
}

/** @param {Object} [overrides] */
function rawMistake(overrides = {}) {
  return {
    id: 'M-900',
    studentId: 'S02',
    subject: 'Mathematics',
    testId: 'T5',
    date: '2026-11-30',
    topic: 'Algebra',
    question: 'Q1',
    marksLost: 4,
    timeTakenSec: 150,
    timeAllocatedSec: 180,
    rushed: false,
    misread: false,
    knewConcept: false,
    slip: false,
    detail: 'Added mistake for the test',
    type: '',
    ...overrides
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

describe('Dashboard derived copy', () => {
  it('names the live leader and costliest test on the seeded log', () => {
    holder.value = makeValue(MISTAKES);
    const el = renderPage(<Dashboard />);
    expect(el.textContent).toContain('Aarav Sharma loses the most');
    expect(el.textContent).toContain('73 marks lost');
    expect(el.textContent).toContain('Unit Test 2 is the costliest test so far');
    expect(el.textContent).toContain('80 marks lost');
    expect(el.textContent).toContain('Measured from 165 recorded mistakes');
    expect(el.textContent).toContain('Conceptual errors cost the class the most marks');
  });

  it('renames the leader when a new mistake flips who loses the most', () => {
    // Six extra 4-mark mistakes take Diya Patel (58 marks) to 82, past
    // Aarav Sharma (73). The subtitle must follow the log, not the seed.
    const extra = Array.from({ length: 6 }, (_, i) => rawMistake({ id: `M-90${i}`, marksLost: 4 }));
    holder.value = makeValue([...MISTAKES, ...extra]);
    const el = renderPage(<Dashboard />);
    expect(el.textContent).toContain('Diya Patel loses the most');
    expect(el.textContent).toContain('82 marks lost');
    expect(el.textContent).not.toContain('Aarav Sharma loses the most');
    expect(el.textContent).toContain('Measured from 171 recorded mistakes');
  });

  it('shows previous vs latest test progress and per-student improvement, measured', () => {
    holder.value = makeValue(MISTAKES);
    const el = renderPage(<Dashboard />);
    expect(el.textContent).toContain('Progress — previous test vs latest test');
    // T4: 66 marks lost, T5: 74 — a measured +8 change.
    expect(el.textContent).toContain('66 → 74');
    expect(el.textContent).toContain('(+8)');
    expect(el.textContent).toContain('Top improvers');
    expect(el.textContent).toContain('Kabir Singh');
    expect(el.textContent).toContain('18 → 9 marks (-9)');
    expect(el.textContent).toContain('Decliners');
  });

  it('updates the progress comparison when a mistake is added to the latest test', () => {
    const extra = [rawMistake({ id: 'M-901', studentId: 'S01', marksLost: 4 })];
    holder.value = makeValue([...MISTAKES, ...extra]);
    const el = renderPage(<Dashboard />);
    // T5 goes 74 -> 78 marks lost, so the delta vs T4 becomes +12.
    expect(el.textContent).toContain('66 → 78');
    expect(el.textContent).toContain('(+12)');
    expect(el.textContent).toContain('Measured from 166 recorded mistakes');
  });
});

describe('Patterns derived copy and subject trends', () => {
  it('shows per-subject per-test trends and a derived costliest-topic line', () => {
    holder.value = makeValue(MISTAKES);
    const el = renderPage(<PatternsPage />);
    expect(el.textContent).toContain('Subject-wise trends by test');
    expect(el.textContent).toContain('Mathematics');
    expect(el.textContent).toContain('37 mistakes · 91 marks in total');
    expect(el.textContent).toContain('The costliest topic is Algebra (Mathematics) at 57 marks');
    expect(el.textContent).toContain('Measured from 165 recorded mistakes');
    // Trend by test carries the change vs the previous test.
    expect(el.textContent).toContain('+10 marks vs previous test');
    expect(el.textContent).not.toContain('most of it Aarav');
    expect(el.textContent).not.toContain('rushed sign slips');
  });

  it('updates the costliest-topic line when a mistake is added', () => {
    const extra = [rawMistake({ id: 'M-901', marksLost: 4 })];
    holder.value = makeValue([...MISTAKES, ...extra]);
    const el = renderPage(<PatternsPage />);
    expect(el.textContent).toContain('The costliest topic is Algebra (Mathematics) at 61 marks');
    expect(el.textContent).toContain('Measured from 166 recorded mistakes');
  });
});

describe('Simulation honest estimates', () => {
  it('labels projections as estimates and states the assumptions', () => {
    holder.value = makeValue(MISTAKES, 'S01');
    const el = renderPage(<SimulationPage />);
    expect(el.textContent).toContain('Projected score (estimate)');
    expect(el.textContent).toContain('Assumptions behind the estimate');
    expect(el.textContent).toContain('Assumes no new mistakes are made');
    expect(el.textContent).toContain('Based only on recorded mistakes');
    expect(el.textContent).toContain('ESTIMATES');
    // Seeded numbers still appear — but derived from the log, not hardcoded.
    expect(el.textContent).toContain('30.8 marks back');
    expect(el.textContent).toContain('1157.8');
  });

  it('recomputes the best-fix line when a mistake is added', () => {
    // One more conceptual 4-mark mistake for Aarav: conceptual marks
    // 44 -> 48, recoverable 30.8 -> 33.6, current score 1127 -> 1123 and
    // projected score 1157.8 -> 1156.6.
    const extra = [rawMistake({ id: 'M-901', studentId: 'S01', marksLost: 4 })];
    holder.value = makeValue([...MISTAKES, ...extra], 'S01');
    const el = renderPage(<SimulationPage />);
    expect(el.textContent).toContain('33.6 marks back');
    expect(el.textContent).toContain('1156.6');
    expect(el.textContent).not.toContain('1157.8');
    expect(el.textContent).not.toContain('30.8 marks back');
  });
});

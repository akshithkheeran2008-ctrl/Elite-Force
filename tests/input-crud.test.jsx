import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import { AppProvider, useApp } from '../src/context/AppContext.jsx';
import Dashboard from '../src/pages/Dashboard.jsx';
import {
  cleanTaxonomyName,
  deleteMistake,
  emptyTaxonomy,
  isSeededMistakeId,
  mapCustomTopicRow,
  taxonomyFromRows,
  updateMistake,
  validateCustomSubject,
  validateCustomTopic,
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

const CUSTOM = {
  subjects: ['Geography'],
  topics: { Geography: ['Maps'], Mathematics: ['Surds'] }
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

function findButton(text) {
  const btn = [...container.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  expect(btn, `button "${text}"`).not.toBeUndefined();
  return btn;
}

describe('validateMistakeInput with a custom taxonomy', () => {
  it('accepts a custom subject and custom topic', () => {
    const form = { ...VALID_FORM, subject: 'Geography', topic: 'Maps' };
    expect(validateMistakeInput(form, STUDENTS, TESTS, CUSTOM)).toEqual(form);
  });

  it('accepts a custom topic under a seeded subject', () => {
    const form = { ...VALID_FORM, topic: 'Surds' };
    expect(validateMistakeInput(form, STUDENTS, TESTS, CUSTOM)).toEqual(form);
  });

  it('rejects a subject in neither list', () => {
    expect(() =>
      validateMistakeInput(
        { ...VALID_FORM, subject: 'Astrology', topic: 'Stars' },
        STUDENTS,
        TESTS,
        CUSTOM
      )
    ).toThrow(/Unknown subject/);
  });

  it('rejects a custom topic under the wrong subject', () => {
    expect(() =>
      validateMistakeInput(
        { ...VALID_FORM, subject: 'Physics', topic: 'Maps' },
        STUDENTS,
        TESTS,
        CUSTOM
      )
    ).toThrow(/Unknown topic/);
  });

  it('still rejects unknown seeded topics without a taxonomy argument', () => {
    expect(() => validateMistakeInput({ ...VALID_FORM, topic: 'Surds' }, STUDENTS, TESTS)).toThrow(
      /Unknown topic/
    );
  });

  it('rejects marksLost outside 1..10 and timeTakenSec outside 5..180', () => {
    for (const marksLost of [0, 11, Number.NaN]) {
      expect(() =>
        validateMistakeInput({ ...VALID_FORM, marksLost }, STUDENTS, TESTS, CUSTOM)
      ).toThrow(/Marks lost/);
    }
    for (const timeTakenSec of [4, 181, Number.NaN]) {
      expect(() =>
        validateMistakeInput({ ...VALID_FORM, timeTakenSec }, STUDENTS, TESTS, CUSTOM)
      ).toThrow(/Time taken/);
    }
  });

  it('sanitizes text: strips control characters and caps lengths', () => {
    const clean = validateMistakeInput(
      {
        ...VALID_FORM,
        question: 'Q1\x07\x1b extra',
        detail: 'x'.repeat(600)
      },
      STUDENTS,
      TESTS,
      CUSTOM
    );
    expect(clean.question).toBe('Q1 extra');
    expect(clean.detail).toHaveLength(500);
  });
});

describe('custom taxonomy name validation', () => {
  it('trims and strips control characters', () => {
    expect(cleanTaxonomyName('  Geography\x07 ')).toBe('Geography');
  });

  it('rejects names shorter than 2 or longer than 40 characters', () => {
    expect(() => cleanTaxonomyName('A')).toThrow(/at least 2/);
    expect(() => cleanTaxonomyName('x'.repeat(41))).toThrow(/at most 40/);
    expect(() => cleanTaxonomyName('   ')).toThrow(/at least 2/);
  });

  it('rejects a custom subject that duplicates a seeded subject', () => {
    expect(() => validateCustomSubject('mathematics', emptyTaxonomy())).toThrow(
      /already a subject/
    );
  });

  it('rejects a duplicate custom subject, case-insensitively', () => {
    expect(() => validateCustomSubject('GEOGRAPHY', CUSTOM)).toThrow(/already one of your/);
  });

  it('rejects a custom subject past the 20-subject cap', () => {
    const full = {
      subjects: Array.from({ length: 20 }, (_, i) => `Subject ${i + 1}`),
      topics: {}
    };
    expect(() => validateCustomSubject('One More', full)).toThrow(/at most 20/);
  });

  it('rejects a custom topic that duplicates a seeded or custom topic', () => {
    expect(() => validateCustomTopic('algebra', 'Mathematics', CUSTOM)).toThrow(/already a topic/);
    expect(() => validateCustomTopic('MAPS', 'Geography', CUSTOM)).toThrow(/already one of your/);
  });

  it('rejects a custom topic for an unknown subject', () => {
    expect(() => validateCustomTopic('Stars', 'Astrology', CUSTOM)).toThrow(/Unknown subject/);
  });

  it('rejects a custom topic past the 30-topics-per-subject cap', () => {
    const full = {
      subjects: ['Geography'],
      topics: { Geography: Array.from({ length: 30 }, (_, i) => `Topic ${i + 1}`) }
    };
    expect(() => validateCustomTopic('One More', 'Geography', full)).toThrow(/at most 30/);
  });
});

describe('custom taxonomy rows', () => {
  it('mapCustomTopicRow maps a database row to the app shape', () => {
    expect(
      mapCustomTopicRow({
        id: 'uuid-1',
        user_id: 'user-1',
        subject: 'Geography',
        topic: 'Maps',
        created_at: '2026-12-11T10:00:00.000Z'
      })
    ).toEqual({ id: 'uuid-1', userId: 'user-1', subject: 'Geography', topic: 'Maps' });
  });

  it('taxonomyFromRows collects subjects and topics, keeping subject-only rows', () => {
    const taxonomy = taxonomyFromRows([
      { id: '1', user_id: 'u', subject: 'Geography', topic: '' },
      { id: '2', user_id: 'u', subject: 'Geography', topic: 'Maps' },
      { id: '3', user_id: 'u', subject: 'Mathematics', topic: 'Surds' }
    ]);
    expect(taxonomy.subjects).toEqual(['Geography', 'Mathematics']);
    expect(taxonomy.topics).toEqual({ Geography: ['Maps'], Mathematics: ['Surds'] });
  });
});

describe('store update/delete in demo mode', () => {
  it('refuses to update or delete a seeded demo mistake', async () => {
    expect(isSeededMistakeId('M-001')).toBe(true);
    expect(isSeededMistakeId('M-166')).toBe(false);
    await expect(updateMistake('M-001', { marksLost: 5 }, null)).rejects.toThrow(/Seeded demo/);
    await expect(deleteMistake('M-001', null)).rejects.toThrow(/Seeded demo/);
  });

  it('updateMistake returns the patch for a user-added id', async () => {
    const out = await updateMistake('M-166', { marksLost: 5 }, null);
    expect(out).toEqual({ id: 'M-166', marksLost: 5 });
  });

  it('deleteMistake returns the id for a user-added id', async () => {
    await expect(deleteMistake('M-166', null)).resolves.toBe('M-166');
  });
});

describe('migration 003_custom_taxonomy.sql sanity', () => {
  const sql = readFileSync(
    join(process.cwd(), 'supabase', 'migrations', '003_custom_taxonomy.sql'),
    'utf8'
  ).toLowerCase();

  it('creates the custom_topics table with the specified columns', () => {
    expect(sql).toContain('create table if not exists public.custom_topics');
    for (const column of ['id uuid primary key', 'user_id uuid', 'subject text', 'topic text']) {
      expect(sql).toContain(column);
    }
    expect(sql).toContain('created_at timestamptz');
  });

  it('enables row level security with an owner-only policy', () => {
    expect(sql).toContain('alter table public.custom_topics enable row level security');
    expect(sql).toContain('on public.custom_topics');
    expect(sql).toContain('user_id = auth.uid()');
  });

  it('prevents duplicate subject/topic pairs per user', () => {
    expect(sql).toContain('unique (user_id, subject, topic)');
  });
});

describe('AppProvider edit/delete flows in demo mode', () => {
  function renderProbe() {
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
    return () => captured;
  }

  it('add -> edit -> delete keeps the seeded numbers exact when undone', () => {
    const getCtx = renderProbe();
    expect(getCtx().mistakes).toHaveLength(165);
    expect(getCtx().kpis.totalMarksLost).toBe(360);

    let added;
    act(() => {
      added = getCtx().addMistake(VALID_FORM);
    });
    expect(added.mistake.id).toBe('M-166');
    expect(getCtx().mistakes).toHaveLength(166);
    expect(getCtx().kpis.totalMarksLost).toBe(362);
    expect(getCtx().isOwnMistake('M-166')).toBe(true);
    expect(getCtx().isOwnMistake('M-001')).toBe(false);

    // Edit: change the marks and the classification evidence. The engine
    // reclassifies: misread beats the original careless verdict.
    const auditBefore = getCtx().auditLog.length;
    let edited;
    act(() => {
      edited = getCtx().editMistake('M-166', {
        ...VALID_FORM,
        marksLost: 5,
        misread: true,
        slip: false
      });
    });
    expect(edited.mistake.marksLost).toBe(5);
    expect(edited.mistake.type).toBe('misreading');
    expect(getCtx().kpis.totalMarksLost).toBe(365);
    expect(getCtx().auditLog.length).toBe(auditBefore + 1);
    expect(getCtx().auditLog.at(-1).action).toBe('MISTAKE_EDITED');

    act(() => {
      getCtx().deleteMistake('M-166');
    });
    expect(getCtx().mistakes).toHaveLength(165);
    expect(getCtx().kpis.totalMarksLost).toBe(360);
    expect(getCtx().auditLog.at(-1).action).toBe('MISTAKE_DELETED');
    expect(getCtx().isOwnMistake('M-166')).toBe(false);
  });

  it('refuses to edit or delete a seeded demo mistake', () => {
    const getCtx = renderProbe();
    expect(() => {
      act(() => {
        getCtx().editMistake('M-001', { ...VALID_FORM, marksLost: 5 });
      });
    }).toThrow(/Only mistakes you logged/);
    expect(() => {
      act(() => {
        getCtx().deleteMistake('M-001');
      });
    }).toThrow(/Only mistakes you logged/);
    expect(getCtx().mistakes).toHaveLength(165);
  });

  it('a deleted id is never reused by the next add', () => {
    const getCtx = renderProbe();
    let first;
    act(() => {
      first = getCtx().addMistake(VALID_FORM);
    });
    expect(first.mistake.id).toBe('M-166');
    act(() => {
      getCtx().deleteMistake('M-166');
    });
    let second;
    act(() => {
      second = getCtx().addMistake(VALID_FORM);
    });
    expect(second.mistake.id).toBe('M-167');
  });

  it('custom subjects and topics flow through the context into validation', () => {
    const getCtx = renderProbe();
    act(() => {
      getCtx().addCustomSubject('  Geography ');
    });
    expect(getCtx().customSubjects).toEqual(['Geography']);
    act(() => {
      getCtx().addCustomTopic('Geography', 'Maps');
    });
    expect(getCtx().customTopics).toEqual({ Geography: ['Maps'] });
    expect(() => {
      act(() => {
        getCtx().addCustomSubject('geography');
      });
    }).toThrow(/already one of your/);

    let added;
    act(() => {
      added = getCtx().addMistake({ ...VALID_FORM, subject: 'Geography', topic: 'Maps' });
    });
    expect(added.mistake.id).toBe('M-166');
    expect(added.mistake.subject).toBe('Geography');
    expect(getCtx().mistakes).toHaveLength(166);
  });
});

describe('Dashboard edit/delete UI in demo mode', () => {
  function renderDashboardWithProbe() {
    let captured = null;
    function Probe() {
      captured = useApp();
      return null;
    }
    renderInto(
      <AppProvider>
        <Probe />
        <Dashboard />
      </AppProvider>
    );
    return () => captured;
  }

  it('edit flow: Edit button prefills the form, Save changes updates the log', () => {
    const getCtx = renderDashboardWithProbe();
    act(() => {
      getCtx().addMistake(VALID_FORM);
    });
    expect(container.textContent).not.toContain('Updated M-166');
    click(findButton('Edit'));
    expect(container.textContent).toContain('Edit mistake M-166');

    const form = [...container.querySelectorAll('form')].find((f) =>
      f.textContent.includes('Save changes')
    );
    expect(form).not.toBeUndefined();
    const marksInput = form.querySelectorAll('input[type="number"]')[0];
    setInputValue(marksInput, '5');
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain('Updated M-166');
    expect(container.textContent).toContain('365');
    const row = [...container.querySelectorAll('tbody tr')].find((tr) =>
      tr.textContent.includes('M-166')
    );
    expect(row.querySelectorAll('td')[5].textContent).toBe('5');
  });

  it('delete flow: first click asks for confirmation, second click removes the row', () => {
    const getCtx = renderDashboardWithProbe();
    act(() => {
      getCtx().addMistake(VALID_FORM);
    });
    expect(container.textContent).toContain('166 mistakes');
    click(findButton('Delete'));
    expect(container.textContent).toContain('Confirm?');
    // Still there after the first click — confirmation is a real step.
    expect(container.textContent).toContain('166 mistakes');
    click(findButton('Confirm?'));
    expect(container.textContent).toContain('165 mistakes');
    expect([...container.querySelectorAll('button')].some((b) => b.textContent === 'Edit')).toBe(
      false
    );
  });

  it('inline custom subject and topic creation, then logging with them', () => {
    renderDashboardWithProbe();
    click(findButton('+ New subject'));
    const subjectInput = container.querySelector('input[aria-label="New subject name"]');
    expect(subjectInput).not.toBeNull();
    setInputValue(subjectInput, 'Geography');
    click(findButton('Add subject'));

    const form = [...container.querySelectorAll('form')].find((f) =>
      f.textContent.includes('Log mistake')
    );
    const selects = form.querySelectorAll('select');
    expect(selects[1].textContent).toContain('Geography');
    setSelectValue(selects[1], 'Geography');
    expect(selects[2].textContent).toContain('Add a topic first');

    click(findButton('+ New topic'));
    const topicInput = container.querySelector('input[aria-label="New topic name"]');
    setInputValue(topicInput, 'Maps');
    click(findButton('Add topic'));
    expect(selects[2].textContent).toContain('Maps');

    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(container.textContent).toContain('Logged as M-166');
    const row = [...container.querySelectorAll('tbody tr')].find((tr) =>
      tr.textContent.includes('M-166')
    );
    expect(row.textContent).toContain('Geography / Maps');
  });

  it('inline add shows a validation error for a duplicate subject', () => {
    renderDashboardWithProbe();
    click(findButton('+ New subject'));
    const subjectInput = container.querySelector('input[aria-label="New subject name"]');
    setInputValue(subjectInput, 'Mathematics');
    click(findButton('Add subject'));
    expect(container.textContent).toContain('already a subject');
  });
});

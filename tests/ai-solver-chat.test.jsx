/**
 * AI Solver chat UX: many questions in one thread without a refresh.
 * Component level with the AI backend mocked at fetch (the same way
 * tests/ai-features.test.jsx mocks it — the /api/token call gets the
 * honest not-configured reply, /api/nvidia gets scripted answers).
 * E2E has no AI mock harness for the solver, so this is the level
 * that can prove the ask → answer → ask-again flow.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { AppProvider } from '../src/context/AppContext.jsx';
import AiSolverPage from '../src/pages/AiSolver.jsx';
import {
  buildSolverContext,
  solverHistoryBudget,
  trimThreadHistory
} from '../src/pages/aiSolverHistory.js';
import { PROMPT_LIMITS } from '../src/services/aiPrompts.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root = null;
let container = null;

function renderSolver() {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root.render(
      <AppProvider>
        <AiSolverPage />
      </AppProvider>
    );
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
  delete window.HTMLElement.prototype.scrollIntoView;
});

async function flush(times = 6) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/**
 * Mock fetch: token endpoint is not configured (client proceeds
 * without a token); each /api/nvidia call takes the next scripted
 * response (a value, or a function returning one / a promise).
 */
function mockAi(responses) {
  const queue = [...responses];
  const fetchMock = vi.fn(async (url) => {
    if (String(url).includes('/api/token')) {
      return jsonResponse(503, { ok: false, code: 'TOKEN_NOT_CONFIGURED' });
    }
    const next = queue.length > 1 ? queue.shift() : queue[0];
    return typeof next === 'function' ? next() : next;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function aiOk(text) {
  return jsonResponse(200, { ok: true, text, model: 'nvidia/nemotron-3.5-bolt-e4b' });
}

function setField(el, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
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

function findButton(el, text) {
  const btn = [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
  expect(btn, `button "${text}"`).toBeDefined();
  return btn;
}

function pressEnter(el, { shiftKey = false } = {}) {
  act(() => {
    el.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true })
    );
  });
}

function nvidiaBodies(fetchMock) {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes('/api/nvidia'))
    .map(([, init]) => JSON.parse(init.body));
}

// ---------------------------------------------------------------------------
// History trimming (page layer, src/pages/aiSolverHistory.js)
// ---------------------------------------------------------------------------

describe('solver history trimming', () => {
  const exchange = (n, qLen = 20, aLen = 400) => [
    { role: 'user', text: `Q${n} ` + 'q'.repeat(qLen) },
    { role: 'ai', text: `A${n} ` + 'a'.repeat(aLen) }
  ];

  it('keeps the whole history when it fits the budget', () => {
    const history = [...exchange(1, 10, 50), ...exchange(2, 10, 50)];
    expect(trimThreadHistory(history, 'next?')).toEqual(history);
    const context = buildSolverContext(history, 'next?');
    expect(context).toContain('Q1');
    expect(context.endsWith('New question:\nnext?')).toBe(true);
    expect(context.length).toBeLessThanOrEqual(PROMPT_LIMITS.question);
  });

  it('drops oldest whole exchanges first and never truncates the new question', () => {
    const history = [1, 2, 3, 4, 5, 6].flatMap((n) => exchange(n));
    const question = 'Brand new question '.repeat(10).trim();
    const kept = trimThreadHistory(history, question);
    const context = buildSolverContext(history, question);
    // Newest exchanges survive, oldest are gone, entries are whole.
    expect(context).toContain('A6');
    expect(context).not.toContain('A1');
    expect(kept.length).toBeLessThan(history.length);
    expect(kept[0].role).toBe('user');
    for (const entry of kept) expect(history).toContain(entry);
    // The new question is present in full and the field fits the
    // builder's question cap, so its tail can never be cut.
    expect(context.endsWith(question)).toBe(true);
    expect(context.length).toBeLessThanOrEqual(PROMPT_LIMITS.question);
  });

  it('sends no history rather than cutting an oversized exchange or the question', () => {
    const history = exchange(1, 20, 5000);
    expect(trimThreadHistory(history, 'short?')).toEqual([]);
    expect(buildSolverContext(history, 'short?')).toBe('short?');
    const hugeQuestion = 'x'.repeat(PROMPT_LIMITS.question + 500);
    expect(solverHistoryBudget(hugeQuestion)).toBe(0);
    expect(buildSolverContext(exchange(1), hugeQuestion)).toBe(hugeQuestion);
  });

  it('budget leaves room for scaffolding plus the full question', () => {
    const question = 'q'.repeat(300);
    const budget = solverHistoryBudget(question);
    expect(budget).toBeLessThan(PROMPT_LIMITS.question - question.length);
    expect(budget).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Chat flow
// ---------------------------------------------------------------------------

describe('AI Solver chat flow', () => {
  it('ask → answer → type again → second answer, same input, no remount', async () => {
    const fetchMock = mockAi([aiOk('## Answer\nFirst answer.'), aiOk('## Answer\nSecond answer.')]);
    const scrollSpy = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollSpy;
    const el = renderSolver();
    const textarea = el.querySelector('textarea');

    setField(textarea, 'First question');
    click(findButton(el, 'Solve it'));
    await flush();

    expect(el.textContent).toContain('First answer.');
    expect(el.textContent).toContain('AI-generated');
    // No duplicated latest-answer panel any more.
    expect(el.textContent).not.toContain('Latest answer');
    // Ask box sits under the thread and is refocused, ready to type.
    const threadHeading = [...el.querySelectorAll('h2')].find(
      (h) => h.textContent.trim() === 'Thread'
    );
    expect(
      threadHeading.compareDocumentPosition(textarea) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(textarea.disabled).toBe(false);
    expect(document.activeElement).toBe(textarea);
    expect(scrollSpy).toHaveBeenCalled();

    // Type the next question straight away — same textarea node.
    setField(textarea, 'Second question');
    click(findButton(el, 'Ask follow-up'));
    await flush();

    expect(el.querySelector('textarea')).toBe(textarea);
    expect(el.textContent).toContain('First question');
    expect(el.textContent).toContain('First answer.');
    expect(el.textContent).toContain('Second question');
    expect(el.textContent).toContain('Second answer.');
    expect(document.activeElement).toBe(textarea);
    // The follow-up prompt carries the earlier exchange as context.
    const bodies = nvidiaBodies(fetchMock);
    expect(bodies).toHaveLength(2);
    expect(bodies[1].input).toContain('First question');
    expect(bodies[1].input).toContain('Second question');
  });

  it('Enter submits, Shift+Enter does not', async () => {
    const fetchMock = mockAi([aiOk('## Answer\nDone.')]);
    const el = renderSolver();
    const textarea = el.querySelector('textarea');

    setField(textarea, 'Line one');
    pressEnter(textarea, { shiftKey: true });
    await flush();
    expect(nvidiaBodies(fetchMock)).toHaveLength(0);
    expect(textarea.value).toBe('Line one');

    pressEnter(textarea);
    await flush();
    expect(nvidiaBodies(fetchMock)).toHaveLength(1);
    expect(el.textContent).toContain('Done.');
    expect(document.activeElement).toBe(textarea);
  });

  it('input is disabled only while loading', async () => {
    let resolveAi;
    mockAi([
      () =>
        new Promise((resolve) => {
          resolveAi = resolve;
        })
    ]);
    const el = renderSolver();
    const textarea = el.querySelector('textarea');

    setField(textarea, 'Slow question');
    click(findButton(el, 'Solve it'));
    await flush(2);
    expect(textarea.disabled).toBe(true);
    expect(el.textContent).toContain('Asking the AI…');

    await act(async () => {
      resolveAi(aiOk('## Answer\nSlow answer.'));
    });
    await flush();
    expect(textarea.disabled).toBe(false);
    expect(el.textContent).toContain('Slow answer.');
    expect(document.activeElement).toBe(textarea);
  });

  it('error path shows in the thread, re-enables and refocuses, then recovers', async () => {
    mockAi([
      // 400: a plain failure the client does not retry (5xx would
      // retry once after a backoff before surfacing).
      jsonResponse(400, { ok: false, code: 'AI_ERROR', message: 'Backend exploded.' }),
      aiOk('## Answer\nRecovered answer.')
    ]);
    const el = renderSolver();
    const textarea = el.querySelector('textarea');

    setField(textarea, 'Doomed question');
    click(findButton(el, 'Solve it'));
    await flush();

    expect(el.textContent).toContain('The AI could not answer');
    expect(el.textContent).toContain('Doomed question');
    expect(textarea.disabled).toBe(false);
    expect(document.activeElement).toBe(textarea);

    setField(textarea, 'Retry question');
    pressEnter(textarea);
    await flush();
    expect(el.textContent).toContain('Recovered answer.');
    expect(el.textContent).not.toContain('The AI could not answer');
  });

  it('New thread clears the conversation in place and the next prompt is fresh', async () => {
    const fetchMock = mockAi([aiOk('## Answer\nOld answer.'), aiOk('## Answer\nFresh answer.')]);
    const el = renderSolver();
    const textarea = el.querySelector('textarea');

    setField(textarea, 'Old question');
    click(findButton(el, 'Solve it'));
    await flush();
    expect(el.textContent).toContain('Old answer.');

    click(findButton(el, 'New thread'));
    await flush(1);
    expect(el.textContent).not.toContain('Old question');
    expect(el.textContent).not.toContain('Old answer.');
    expect(el.textContent).toContain('No answer yet');
    expect(document.activeElement).toBe(textarea);

    setField(textarea, 'Fresh question');
    click(findButton(el, 'Solve it'));
    await flush();
    expect(el.textContent).toContain('Fresh answer.');
    const bodies = nvidiaBodies(fetchMock);
    expect(bodies[1].input).toContain('Fresh question');
    expect(bodies[1].input).not.toContain('Old question');
  });

  it('changing the subject mid-thread keeps the thread', async () => {
    mockAi([aiOk('## Answer\nKept answer.')]);
    const el = renderSolver();
    const textarea = el.querySelector('textarea');
    setField(textarea, 'Kept question');
    click(findButton(el, 'Solve it'));
    await flush();
    expect(el.textContent).toContain('Kept answer.');

    const subjectSelect = el.querySelector('select');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    const other = [...subjectSelect.options].find((o) => o.value !== subjectSelect.value);
    act(() => {
      setter.call(subjectSelect, other.value);
      subjectSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush(1);
    expect(el.textContent).toContain('Kept question');
    expect(el.textContent).toContain('Kept answer.');
  });
});

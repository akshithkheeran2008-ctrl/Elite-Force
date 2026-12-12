import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach, beforeEach, vi } from 'vitest';
import { answerQuestion } from '../src/services/chatbot.js';
import { analyseAll } from '../src/services/index.js';
import { MISTAKES } from '../src/data/index.js';
import Chatbot from '../src/components/Chatbot.jsx';
import { AppProvider } from '../src/context/AppContext.jsx';
import { callAi } from '../src/services/aiClient.js';

// The AI backend is mocked: general questions must reach callAi,
// student-data questions must never do so. No live AI in tests.
vi.mock('../src/services/aiClient.js', () => ({ callAi: vi.fn() }));

// Tell React this is a test environment so act() works without warnings.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function chatData() {
  return analyseAll(MISTAKES);
}

describe('chatbot brain', () => {
  it('answers a student profile from engine data', () => {
    const answer = answerQuestion('Aarav Sharma', chatData());
    expect(answer).toContain('Aarav Sharma (S01)');
    expect(answer).toContain('30 mistakes');
    expect(answer).toContain('73 marks lost');
    expect(answer).toContain('Conceptual');
    expect(answer).toContain('15 mistakes');
    expect(answer).toContain('44 marks lost');
    expect(answer).toContain('Algebra (Mathematics)');
  });

  it('answers a student by first name only', () => {
    const answer = answerQuestion('Diya Patel', chatData());
    expect(answer).toContain('Diya Patel (S02)');
    expect(answer).toContain('30 mistakes');
    expect(answer).toContain('58 marks lost');
    expect(answer).toContain('Time Pressure');
    expect(answer).toContain('19 mistakes');
    expect(answer).toContain('36 marks lost');
  });

  it('names the student who loses the most marks', () => {
    const answer = answerQuestion('Who loses the most marks?', chatData());
    expect(answer).toContain('Aarav Sharma loses the most marks');
    expect(answer).toContain('73 marks');
  });

  it('answers the class summary', () => {
    const answer = answerQuestion('class summary', chatData());
    expect(answer).toContain('Class of 8 students');
    expect(answer).toContain('165 mistakes');
    expect(answer).toContain('360 marks lost');
    expect(answer).toContain('Conceptual');
    expect(answer).toContain('Algebra');
  });

  it('answers an error type with class totals and worst student', () => {
    const answer = answerQuestion('conceptual errors', chatData());
    expect(answer).toContain('Conceptual errors');
    expect(answer).toContain('49 mistakes');
    expect(answer).toContain('154 marks lost');
    expect(answer).toContain('Aarav Sharma');
  });

  it('answers a subject with its top topic', () => {
    const answer = answerQuestion('Mathematics', chatData());
    expect(answer).toContain('Mathematics: 37 mistakes, 91 marks lost');
    expect(answer).toContain('Top topic: Algebra');
  });

  it('answers a topic', () => {
    const answer = answerQuestion('Algebra', chatData());
    expect(answer).toContain('Algebra (Mathematics): 23 mistakes, 57 marks lost');
  });

  it('compares a student against the class average', () => {
    const answer = answerQuestion('Compare Aarav', chatData());
    expect(answer).toContain('ranked 8 of 8');
    expect(answer).toContain('20.6 mistakes');
    expect(answer).toContain('45 marks lost');
  });

  it('simulates fixing an error type', () => {
    const answer = answerQuestion('What if Aarav fixes conceptual errors?', chatData());
    expect(answer).toContain('30.8 marks recoverable');
    expect(answer).toContain('1127');
    expect(answer).toContain('1157.8');
    expect(answer).toContain('96.5%');
  });

  it('answers a fix plan with its first step', () => {
    const answer = answerQuestion('Fix plan for Diya', chatData());
    expect(answer).toContain('Fix plan for Diya Patel');
    expect(answer).toContain('Step 1: Algebra (Mathematics)');
    expect(answer).toContain('recovers 14 marks at 70%');
  });

  it('answers the trend across tests', () => {
    const answer = answerQuestion('trend', chatData());
    expect(answer).toContain('Marks lost per test');
    expect(answer).toContain('Worst test: Unit Test 2 with 80 marks lost');
  });

  it('greets and falls back helpfully for unknown questions', () => {
    expect(answerQuestion('hello', chatData())).toContain('Hello!');
    expect(answerQuestion('blabla nonsense', chatData())).toContain('No match');
  });
});

describe('chatbot UI', () => {
  let root = null;
  let container = null;

  beforeEach(() => {
    vi.mocked(callAi).mockReset();
    vi.mocked(callAi).mockResolvedValue({ ok: true, text: 'Mocked AI answer.' });
  });

  /** Render the chatbot and open the panel. */
  function renderOpenChat() {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <AppProvider>
          <Chatbot />
        </AppProvider>
      );
    });
    const openButton = container.querySelector(
      'button[aria-label="Open Elite Force Assistant chatbot"]'
    );
    act(() => openButton.click());
    return container;
  }

  /** Type a question into the input and click Send (inside act). */
  function typeAndSend(question) {
    const input = container.querySelector('#eliteforce-chat-input');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    act(() => {
      setter.call(input, question);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const send = container.querySelector('button[aria-label="Send message"]');
    act(() => send.click());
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

  it('opens, answers a suggestion, and accepts typed questions', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <AppProvider>
          <Chatbot />
        </AppProvider>
      );
    });
    const openButton = container.querySelector(
      'button[aria-label="Open Elite Force Assistant chatbot"]'
    );
    act(() => openButton.click());
    expect(container.querySelector('[role="dialog"]')).toBeTruthy();
    const suggestion = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Who loses the most marks?'
    );
    act(() => suggestion.click());
    expect(container.textContent).toContain('Aarav Sharma loses the most marks');
    const input = container.querySelector('#eliteforce-chat-input');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    act(() => {
      setter.call(input, 'Mathematics');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    const send = container.querySelector('button[aria-label="Send message"]');
    act(() => send.click());
    expect(container.textContent).toContain('91 marks lost');
    // Data questions are engine-only: no AI call, no AI label.
    expect(callAi).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('AI-generated');
  });

  it('opens at the tall default size, not the old half-screen panel', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <AppProvider>
          <Chatbot />
        </AppProvider>
      );
    });
    const openButton = container.querySelector(
      'button[aria-label="Open Elite Force Assistant chatbot"]'
    );
    act(() => openButton.click());
    const dialog = container.querySelector('[role="dialog"]');
    // Geometry itself is asserted in e2e/chatbot.spec.js (boundingBox);
    // here we pin the classes that produce it.
    expect(dialog.className).toContain('fixed!');
    expect(dialog.className).toContain('h-[min(80dvh,720px)]');
    expect(dialog.className).toContain('w-[min(94vw,400px)]');
    expect(dialog.className).toContain('max-h-[calc(100dvh-11rem)]');
    expect(dialog.className).toContain('md:max-h-[calc(100dvh-7rem)]');
    expect(dialog.className).not.toContain('55vh');
    expect(dialog.className).not.toContain('320px');
    // Messages flex to fill the taller panel; input stays pinned below.
    const messages = container.querySelector('[aria-label="Chat messages"]');
    expect(messages.className).toContain('flex-1');
    expect(messages.className).toContain('min-h-0');
  });

  it('routes a general question to AI with a label, typing indicator, and zero student data', async () => {
    let resolveAi;
    vi.mocked(callAi).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveAi = resolve;
        })
    );
    renderOpenChat();
    typeAndSend('explain photosynthesis');
    // While awaiting the AI: typing indicator, input disabled.
    expect(container.textContent).toContain('Thinking…');
    expect(container.querySelector('#eliteforce-chat-input').disabled).toBe(true);
    // The AI client is lazy-loaded, so wait for the call to land.
    await vi.waitFor(() => expect(callAi).toHaveBeenCalledTimes(1));
    const call = vi.mocked(callAi).mock.calls[0][0];
    expect(call.task).toBe('tutor');
    expect(call.input).toContain('explain photosynthesis');
    // Zero student data in the prompt.
    expect(call.input).not.toContain('Aarav');
    expect(call.input).not.toContain('S01');
    expect(call.input).not.toContain('marks lost');
    await act(async () => {
      resolveAi({ ok: true, text: 'Photosynthesis is how plants make food from sunlight.' });
    });
    expect(container.textContent).toContain('Photosynthesis is how plants make food');
    expect(container.textContent).toContain('AI-generated');
    expect(container.textContent).not.toContain('Thinking…');
    expect(container.querySelector('#eliteforce-chat-input').disabled).toBe(false);
    // A following data question is engine-only and unlabelled: the
    // label count stays at one and callAi is not called again.
    typeAndSend('Mathematics');
    expect(container.textContent).toContain('91 marks lost');
    expect(callAi).toHaveBeenCalledTimes(1);
    expect(container.textContent.match(/AI-generated/g)).toHaveLength(1);
  });

  it('keeps an unmatched student-data question on the engine fallback, never AI', () => {
    renderOpenChat();
    typeAndSend('why are my marks low?');
    expect(container.textContent).toContain('No match');
    expect(callAi).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('AI-generated');
  });

  it('shows an honest in-chat message when the AI is not configured', async () => {
    vi.mocked(callAi).mockResolvedValue({
      ok: false,
      error: 'AI is not set up yet. Ask a teacher to configure it — no AI answer is available.',
      code: 'AI_NOT_CONFIGURED'
    });
    renderOpenChat();
    typeAndSend('how do I make roti?');
    await vi.waitFor(() => expect(container.textContent).toContain('AI is not set up yet'));
    expect(container.textContent).not.toContain('AI-generated');
    expect(container.textContent).not.toContain('Thinking…');
    expect(container.querySelector('#eliteforce-chat-input').disabled).toBe(false);
  });

  it('header close and maximize buttons work (drag must not swallow their clicks)', () => {
    renderOpenChat();
    const maximize = container.querySelector('button[aria-label="Maximize chatbot"]');
    // A real press starts with pointerdown on the button, inside the
    // drag header; the drag handler must not capture that pointer.
    act(() => {
      maximize.dispatchEvent(
        new window.PointerEvent('pointerdown', { bubbles: true, pointerId: 1 })
      );
    });
    act(() => maximize.click());
    expect(
      container.querySelector('button[aria-label="Restore chatbot to small size"]')
    ).toBeTruthy();
    const closeButton = container.querySelector(
      'button[aria-label="Close Elite Force Assistant chatbot"]'
    );
    act(() => {
      closeButton.dispatchEvent(
        new window.PointerEvent('pointerdown', { bubbles: true, pointerId: 2 })
      );
    });
    act(() => closeButton.click());
    expect(container.querySelector('[role="dialog"]')).toBeFalsy();
  });

  it('renders **bold** in AI replies as bold, not literal asterisks', async () => {
    vi.mocked(callAi).mockResolvedValue({
      ok: true,
      text: '1. **Make Dough:** mix flour and water.'
    });
    renderOpenChat();
    typeAndSend('how to make roti');
    await vi.waitFor(() => expect(container.textContent).toContain('Make Dough:'));
    expect(container.textContent).not.toContain('**');
    const strong = [...container.querySelectorAll('strong')].find(
      (s) => s.textContent === 'Make Dough:'
    );
    expect(strong).toBeTruthy();
  });
});

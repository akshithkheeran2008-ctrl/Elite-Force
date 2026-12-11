import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, afterEach } from 'vitest';
import { answerQuestion } from '../src/services/chatbot.js';
import { analyseAll } from '../src/services/index.js';
import { MISTAKES } from '../src/data/index.js';
import Chatbot from '../src/components/Chatbot.jsx';
import { AppProvider } from '../src/context/AppContext.jsx';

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
  });
});

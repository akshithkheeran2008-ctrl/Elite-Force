import { describe, expect, it } from 'vitest';
import { answerQuestion, chatSuggestionsFor, resolveChatContext } from '../src/services/chatbot.js';
import { analyseAll } from '../src/services/index.js';
import { MISTAKES } from '../src/data/index.js';
import { seededFeedback } from '../src/services/feedback.js';

function chatData() {
  return analyseAll(MISTAKES);
}

const student = { role: 'student', student_id: 'S01' };
const parent = { role: 'parent', student_id: 'S01' };
const teacher = { role: 'teacher' };
const unlinked = { role: 'student', student_id: null };

function options(profile, extra = {}) {
  return { profile, feedback: seededFeedback(), ...extra };
}

describe('chatbot answers about the details typed', () => {
  it('answers "my weak subjects" for the signed-in student', () => {
    const answer = answerQuestion('my weak subjects', chatData(), undefined, options(student));
    expect(answer).toContain("Aarav Sharma's weak subjects");
    expect(answer).toContain('Mathematics — 12 mistakes, 35 marks lost');
    expect(answer).toContain('Biggest weakness: Algebra (Mathematics) — 11 mistakes, 33 marks lost');
    expect(answer).toContain('Conceptual (44 marks lost)');
  });

  it('answers a parent about their linked child', () => {
    const answer = answerQuestion(
      "my child's weak subjects",
      chatData(),
      undefined,
      options(parent)
    );
    expect(answer).toContain("Aarav Sharma's weak subjects");
    expect(answer).not.toContain('Diya');
  });

  it('breaks one student down by the subject typed', () => {
    const answer = answerQuestion(
      'how many marks did I lose in Mathematics?',
      chatData(),
      undefined,
      options(student)
    );
    expect(answer).toContain('Aarav Sharma in Mathematics: 12 mistakes, 35 marks lost');
    expect(answer).toContain('Top topic: Algebra — 11 mistakes, 33 marks lost');
    expect(answer).toContain('Top error type here: Conceptual — 35 marks lost');
  });

  it('breaks one student down by the topic typed', () => {
    const answer = answerQuestion('my Algebra mistakes', chatData(), undefined, options(student));
    expect(answer).toContain('Aarav Sharma — Algebra (Mathematics): 11 mistakes, 33 marks lost');
    expect(answer).toContain('Seen in: Unit Test 1, Unit Test 2, Mid-Term, Unit Test 3, Pre-Board');
  });

  it('answers one test score for the signed-in student', () => {
    const answer = answerQuestion('my Pre-Board score', chatData(), undefined, options(student));
    expect(answer).toContain('Aarav Sharma in Pre-Board: 226/240');
    expect(answer).toContain('6 mistakes, 14 marks lost');
  });

  it('answers the total score, not the per-test list', () => {
    const answer = answerQuestion('what is my total score?', chatData(), undefined, options(student));
    expect(answer).toContain("Aarav Sharma's total score: 1127/1200");
    expect(answer).toContain('73 marks lost');
  });

  it('lists all test scores when asked for them', () => {
    const answer = answerQuestion('my test scores', chatData(), undefined, options(student));
    expect(answer).toContain("Aarav Sharma's test scores");
    expect(answer).toContain('Pre-Board 226/240');
    expect(answer).toContain('Unit Test 2 224/240');
  });

  it('names the mistakes the student keeps repeating', () => {
    const answer = answerQuestion('which mistakes do I repeat?', chatData(), undefined, options(student));
    expect(answer).toContain('Aarav Sharma keeps repeating');
    expect(answer).toContain('Algebra (Mathematics) — 11 mistakes, 33 marks lost');
  });

  it('recommends what to practise from the real fix plan', () => {
    const answer = answerQuestion('what should I practise?', chatData(), undefined, options(student));
    expect(answer).toContain('Aarav Sharma should start with Algebra (Mathematics)');
    expect(answer).toContain('Conceptual, 11 mistakes, 33 marks lost');
    expect(answer).toContain('recovers about 23.1 marks at 70%');
    expect(answer).toContain('35.7 marks are recoverable');
  });

  it('quotes the teacher feedback for the signed-in student', () => {
    const answer = answerQuestion(
      'what did the teacher say about me?',
      chatData(),
      undefined,
      options(student)
    );
    expect(answer).toContain('Teacher feedback for Aarav Sharma');
    expect(answer).toContain('Demo Teacher (30 Nov 2026)');
    expect(answer).toContain('Algebra basics need a rebuild');
  });

  it('answers whether the student is improving across tests', () => {
    const answer = answerQuestion('am I improving?', chatData(), undefined, options(student));
    expect(answer).toContain("Aarav Sharma's marks lost per test");
    expect(answer).toContain('Unit Test 1 14');
    expect(answer).toContain('Pre-Board 14');
    expect(answer).toContain('Steady');
  });

  it('scopes an error type to the signed-in student', () => {
    const answer = answerQuestion('conceptual errors', chatData(), undefined, options(student));
    expect(answer).toContain('Conceptual errors for Aarav Sharma: 15 mistakes, 44 marks lost');
    expect(answer).not.toContain('49 mistakes');
  });

  it('scopes a bare subject to the signed-in student', () => {
    const answer = answerQuestion('Mathematics', chatData(), undefined, options(student));
    expect(answer).toContain('Aarav Sharma in Mathematics: 12 mistakes, 35 marks lost');
  });

  it('scopes a bare topic to the signed-in student', () => {
    const answer = answerQuestion('Algebra', chatData(), undefined, options(student));
    expect(answer).toContain('Aarav Sharma — Algebra (Mathematics): 11 mistakes, 33 marks lost');
  });

  it('answers a fix plan and a simulation for "me"', () => {
    expect(answerQuestion('fix plan for me', chatData(), undefined, options(student))).toContain(
      'Fix plan for Aarav Sharma: 35.7 marks recoverable'
    );
    expect(
      answerQuestion('what if I fix conceptual errors?', chatData(), undefined, options(student))
    ).toContain('If Aarav Sharma fixes Conceptual errors at 70%');
    expect(answerQuestion('compare me with the class', chatData(), undefined, options(student))).toContain(
      'Aarav Sharma is ranked 8 of 8'
    );
  });
});

describe('chatbot remembers the conversation', () => {
  it('resolves "his" to the student named in the previous question', () => {
    const data = chatData();
    const context = resolveChatContext('Aarav Sharma', data, undefined, options(teacher));
    expect(context.studentId).toBe('S01');
    const answer = answerQuestion('what about his Algebra mistakes?', data, undefined, {
      ...options(teacher),
      context
    });
    expect(answer).toContain('Aarav Sharma — Algebra (Mathematics): 11 mistakes, 33 marks lost');
  });

  it('keeps the student when the follow-up names only a subject', () => {
    const data = chatData();
    const context = resolveChatContext('Diya Patel', data, undefined, options(teacher));
    const answer = answerQuestion('and her Mathematics mistakes?', data, undefined, {
      ...options(teacher),
      context
    });
    expect(answer).toContain('Diya Patel in Mathematics:');
  });
});

describe('chatbot privacy for students and parents', () => {
  it('refuses class-wide questions from a student', () => {
    const data = chatData();
    expect(answerQuestion('who loses the most marks?', data, undefined, options(student))).toContain(
      'I can only show your own data here'
    );
    expect(answerQuestion('who loses the fewest marks?', data, undefined, options(student))).toContain(
      'I can only show your own data here'
    );
  });

  it('refuses another student by name', () => {
    const answer = answerQuestion('Diya Patel', chatData(), undefined, options(student));
    expect(answer).toContain('I can only show your own data here');
    expect(answer).not.toContain('58 marks lost');
  });

  it('gives a parent the linked child, never another child', () => {
    const answer = answerQuestion('Diya Patel', chatData(), undefined, options(parent));
    expect(answer).toContain("I can only show your linked child's data here");
    expect(answer).not.toContain('58 marks lost');
  });

  it('tells an unlinked account that nothing is linked yet', () => {
    const answer = answerQuestion('my weak subjects', chatData(), undefined, options(unlinked));
    expect(answer).toContain('No student is linked to this account yet');
  });

  it('still answers class-wide questions for a teacher', () => {
    const data = chatData();
    expect(answerQuestion('who loses the most marks?', data, undefined, options(teacher))).toContain(
      'Aarav Sharma loses the most marks: 73 marks'
    );
    expect(answerQuestion('who loses the fewest marks?', data, undefined, options(teacher))).toContain(
      'Rohan Mehta loses the fewest marks: 34 marks'
    );
    expect(answerQuestion('how did Aarav do in Pre-Board?', data, undefined, options(teacher))).toContain(
      'Aarav Sharma in Pre-Board: 226/240'
    );
  });
});

describe('chatbot suggestions per role', () => {
  it('suggests self questions for students and parents', () => {
    expect(chatSuggestionsFor('student')).toContain('My weak subjects');
    expect(chatSuggestionsFor('student')).toContain('What should I practise?');
    expect(chatSuggestionsFor('parent')).toContain("My child's weak subjects");
    expect(chatSuggestionsFor('teacher')).toContain('Who loses the most marks?');
    expect(chatSuggestionsFor(null)).toContain('Who loses the most marks?');
  });
});

/**
 * Elite Force Assistant — hybrid chatbot brain.
 *
 * Deliberate contrast with the AI Solver (subject-only): the chatbot
 * answers ANY question. Questions about student/class data are
 * computed from the live engine analysis (simulated data), never
 * hardcoded verdicts, so every number can be traced to the engine.
 * Clearly-general questions (cooking, science concepts, general
 * knowledge, writing help) are routed to the real AI by the
 * component via services/aiClient.js — see routeChatQuestion below
 * for the exact routing rule. The AI prompt carries zero student
 * data (see buildChatAssistantPrompt in services/aiPrompts.js).
 *
 * The chatbot answers about the details the user actually types:
 * - It knows who is asking (the signed-in profile): "my weak subjects",
 *   "my Pre-Board score", "what should I practise?" resolve to the
 *   signed-in student, or the linked child for a parent.
 * - It remembers the conversation: after "Aarav Sharma", a follow-up
 *   like "what about his Algebra mistakes?" still means Aarav.
 * - It breaks answers down by the entered detail: a student + a
 *   subject, a student + a topic, a student + a test — each gets its
 *   own numbers, not the class totals.
 * - It enforces the same privacy as the pages: a student or parent
 *   only ever hears about their own (or their linked child's) data.
 *   Class-wide answers (worst student, class summary) are teacher-only;
 *   anyone else gets a redirect to ask about themselves.
 */

import {
  ERROR_TYPE_LABELS,
  STUDENTS,
  SUBJECTS,
  TOPICS,
  TESTS,
  testName
} from '../data/index.js';
import {
  compareStudent,
  errorProfile,
  fixPlan,
  simulateFix,
  TOTAL_POSSIBLE_MARKS
} from './index.js';
import { scopedStudentId, visibleStudentIds } from './access.js';
import { feedbackForStudent } from './feedback.js';

/**
 * @typedef {Object} ChatData
 * @property {import('./profile.js').ClassifiedMistake[]} mistakes
 * @property {import('./profile.js').ErrorProfile[]} profiles
 * @property {import('./profile.js').ErrorProfile} classProfile
 * @property {{ totalStudents: number, totalMistakes: number, totalMarksLost: number, avgMarksLostPerStudent: number, avgMistakesPerStudent: number, topErrorType: string, topErrorTypeMarksLost: number, topTopic: string, topTopicMarksLost: number, repeatTopicCount: number }} kpis
 * @property {{ testId: string, count: number, marksLost: number }[]} trend
 */

/**
 * @typedef {Object} ChatContext
 * @property {string | null} [studentId] last student this conversation talked about
 * @property {string | null} [subject] last subject this conversation talked about
 * @property {string | null} [topic] last topic this conversation talked about
 */

/**
 * @typedef {Object} ChatOptions
 * @property {import('./access.js').RoleProfile | null} [profile] signed-in profile; null = no sign-in (full class access, as before)
 * @property {string[] | null} [assignedIds] teacher's assigned student ids (demo mode: null = whole class)
 * @property {import('./feedback.js').Feedback[]} [feedback] teacher feedback rows
 * @property {ChatContext} [context] what this conversation already talked about
 */

/**
 * @param {string} text
 * @returns {string}
 */
function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @param {string} q normalized question
 * @param {...string} words
 * @returns {boolean} whether the question mentions any of the words
 */
function has(q, ...words) {
  return words.some((word) => q.includes(word));
}

/** @param {number} n @returns {string} */
function num(n) {
  return String(Math.round(n * 10) / 10);
}

/** @param {string} iso ISO timestamp @returns {string} e.g. "30 Nov 2026" */
function shortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

export const CHAT_SUGGESTIONS = [
  'Aarav Sharma profile',
  'Who loses the most marks?',
  'Fix plan for Diya',
  'Compare Aarav',
  'What if Aarav fixes conceptual errors?',
  'Mathematics',
  'Explain photosynthesis'
];

/**
 * Suggestion chips for each role. Students and parents ask about
 * themselves (or their child); teachers keep the class-wide set.
 * @param {string | null | undefined} role
 * @returns {string[]}
 */
export function chatSuggestionsFor(role) {
  if (role === 'student') {
    return [
      'My weak subjects',
      'My Pre-Board score',
      'What should I practise?',
      'What did the teacher say about me?',
      'Am I improving?',
      'Explain photosynthesis'
    ];
  }
  if (role === 'parent') {
    return [
      "My child's weak subjects",
      "My child's Pre-Board score",
      'Teacher feedback for my child',
      'What should my child practise?',
      'Explain photosynthesis'
    ];
  }
  return CHAT_SUGGESTIONS;
}

/** All topics, longest first so multi-word topics match before short ones. */
const ALL_TOPICS = Object.entries(TOPICS)
  .flatMap(([subject, topics]) => topics.map((topic) => ({ topic, subject })))
  .sort((a, b) => b.topic.length - a.topic.length);

/**
 * Find a student record by id, falling back to a minimal record.
 * @param {string} id
 * @param {{ id: string, name: string, grade: string }[]} [students] roster
 *   to search — defaults to the seeded STUDENTS.
 * @returns {{ id: string, name: string, grade: string }}
 */
function studentById(id, students = STUDENTS) {
  return students.find((s) => s.id === id) ?? { id, name: id, grade: '' };
}

/**
 * Find a student by id, full name, first name, or last name.
 * @param {string} q normalized question
 * @param {{ id: string, name: string, grade: string }[]} [students] roster
 *   to search — defaults to the seeded STUDENTS.
 * @returns {{ id: string, name: string, grade: string } | null}
 */
function findStudent(q, students = STUDENTS) {
  const byId = students.find((s) => q.includes(s.id.toLowerCase()));
  if (byId) return byId;
  const sorted = [...students].sort((a, b) => b.name.length - a.name.length);
  for (const s of sorted) {
    if (q.includes(normalize(s.name))) return s;
  }
  for (const s of sorted) {
    const [first, last] = normalize(s.name).split(' ');
    if (
      (first && new RegExp(`\\b${first}\\b`).test(q)) ||
      (last && new RegExp(`\\b${last}\\b`).test(q))
    ) {
      return s;
    }
  }
  return null;
}

/**
 * Find an error type by id ("time-pressure") or label ("Time Pressure").
 * @param {string} q normalized question
 * @returns {string | null}
 */
function findErrorType(q) {
  for (const id of Object.keys(ERROR_TYPE_LABELS)) {
    const label = ERROR_TYPE_LABELS[id] ?? id;
    if (q.includes(id.replace('-', ' ')) || q.includes(normalize(label))) return id;
  }
  return null;
}

/**
 * Find a subject by name.
 * @param {string} q normalized question
 * @returns {string | null}
 */
function findSubject(q) {
  return SUBJECTS.find((s) => q.includes(normalize(s))) ?? null;
}

/**
 * Find a topic by name (word-boundary match, so "Light" does not fire on
 * "slightly" and "Force" does not fire on "before").
 * @param {string} q normalized question
 * @returns {{ topic: string, subject: string } | null}
 */
function findTopic(q) {
  for (const t of ALL_TOPICS) {
    const norm = normalize(t.topic);
    const pattern = new RegExp(`\\b${norm.replace(/ /g, '\\s+')}\\b`);
    if (pattern.test(q)) return t;
  }
  return null;
}

/**
 * Find a test by name ("Pre-Board", "Mid-Term", "Unit Test 2") or id
 * ("T5"). Names are matched on the normalized question.
 * @param {string} q normalized question
 * @returns {{ id: string, name: string, date: string, totalMarks: number } | null}
 */
function findTest(q) {
  for (const t of TESTS) {
    if (q.includes(normalize(t.name))) return t;
  }
  const idMatch = /\bt([1-9])\b/.exec(q);
  if (idMatch) {
    const found = TESTS.find((t) => t.id === `T${idMatch[1]}`);
    if (found) return found;
  }
  return null;
}

/** Does the question talk about the asker themselves?
 * @param {string} q normalized question */
function selfRefers(q) {
  return (
    /\b(my|mine|me|myself|my child|our child)\b/.test(q) ||
    /\b(what should i|how do i|how can i|am i|do i|will i|can i)\b/.test(q)
  );
}

/** Does the question point back at someone already mentioned?
 * @param {string} q normalized question */
function pronounRefers(q) {
  return /\b(his|her|their|he|she|they|that student|that child|him)\b/.test(q);
}

/** Does the question point back at a subject/topic already mentioned?
 * @param {string} q normalized question */
function thatRefers(q) {
  return /\b(it|that|this)\b/.test(q);
}

/**
 * What this question is about: which student (if any), which subject,
 * which topic — resolved from the words typed, then from the
 * conversation so far, then from who is signed in.
 * @param {string} q normalized question
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @param {ChatOptions} [options]
 * @returns {{ student: { id: string, name: string, grade: string } | null, studentExplicit: boolean, subject: string | null, topic: { topic: string, subject: string } | null, role: string | null, scopedId: string | null, visibleIds: string[], blocked: boolean, blockedName: string | null }}
 */
function resolveScope(q, data, students = STUDENTS, options = {}) {
  const profile = options.profile ?? null;
  const role = profile?.role ?? null;
  const scopedId = scopedStudentId(profile);
  const visibleIds = profile
    ? visibleStudentIds(profile, students, options.assignedIds ?? null)
    : students.map((s) => s.id);
  const visible = new Set(visibleIds);
  const context = options.context ?? {};

  /** @type {{ id: string, name: string, grade: string } | null} */
  let student = null;
  let blocked = false;
  /** @type {string | null} */
  let blockedName = null;
  const explicit = findStudent(q, students);
  if (explicit) {
    if (visible.has(explicit.id)) {
      student = explicit;
    } else {
      blocked = true;
      blockedName = explicit.name;
    }
  } else if (selfRefers(q) && scopedId && visible.has(scopedId)) {
    student = studentById(scopedId, students);
  } else if (pronounRefers(q) && context.studentId && visible.has(context.studentId)) {
    student = studentById(context.studentId, students);
  } else if ((role === 'student' || role === 'parent') && scopedId && visible.has(scopedId)) {
    // A signed-in student or parent asking anything without naming
    // someone is asking about themselves (or their child).
    student = studentById(scopedId, students);
  }

  const subject = findSubject(q) ?? (thatRefers(q) ? (context.subject ?? null) : null);
  // The conversation memory stores a topic by name only; map it back
  // to its { topic, subject } pair before reusing it.
  /** @type {{ topic: string, subject: string } | null} */
  const contextTopic =
    typeof context.topic === 'string'
      ? (ALL_TOPICS.find((t) => t.topic === context.topic) ?? null)
      : null;
  const topic = findTopic(q) ?? (thatRefers(q) ? contextTopic : null);

  return {
    student,
    studentExplicit: explicit !== null,
    subject,
    topic,
    role,
    scopedId,
    visibleIds,
    blocked,
    blockedName
  };
}

/**
 * What this question talked about, for the conversation memory the
 * component keeps between questions. Explicit mentions win; pronouns
 * keep the previous student/subject/topic; a signed-in student or
 * parent defaults to themselves (or their child).
 * @param {string} question
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @param {ChatOptions} [options]
 * @returns {ChatContext}
 */
export function resolveChatContext(question, data, students = STUDENTS, options = {}) {
  const scope = resolveScope(normalize(question), data, students, options);
  const previous = options.context ?? {};
  return {
    studentId: scope.student?.id ?? previous.studentId ?? null,
    subject: scope.subject ?? previous.subject ?? null,
    topic: scope.topic?.topic ?? previous.topic ?? null
  };
}

/**
 * Privacy redirect for a student or parent asking about the class or
 * another student. Teachers (and unsigned callers) never see this.
 * @param {string | null} role
 * @returns {string}
 */
function privacyRedirect(role) {
  if (role === 'parent') {
    return "I can only show your linked child's data here — ask about them, like \"my child's weak subjects\" or \"teacher feedback for my child\".";
  }
  return 'I can only show your own data here — ask about yourself, like "my weak subjects" or "my Pre-Board score".';
}

/** Message when a signed-in student/parent has no student linked yet.
 * @param {string | null} role */
function unlinkedMessage(role) {
  if (role === 'parent') {
    return 'No child is linked to this account yet, so there is nothing to show. Ask your teacher or school admin to link your child to this account.';
  }
  return 'No student is linked to this account yet, so there is nothing to show. Ask your teacher or school admin to link your student record to this account.';
}

/**
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {string} studentId
 * @returns {{ subject: string, count: number, marksLost: number }[]}
 */
function subjectBreakdown(mistakes, studentId) {
  const bySubject = new Map();
  for (const m of mistakes.filter((x) => x.studentId === studentId)) {
    const row = bySubject.get(m.subject) ?? { count: 0, marksLost: 0 };
    row.count += 1;
    row.marksLost += m.marksLost;
    bySubject.set(m.subject, row);
  }
  return [...bySubject.entries()]
    .map(([subject, row]) => ({ subject, ...row }))
    .sort((a, b) => b.marksLost - a.marksLost);
}

/**
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {string} studentId
 * @param {string} testId
 * @returns {{ count: number, marksLost: number, score: number }}
 */
function testScore(mistakes, studentId, testId) {
  const rows = mistakes.filter((m) => m.studentId === studentId && m.testId === testId);
  const marksLost = rows.reduce((s, m) => s + m.marksLost, 0);
  const total = TESTS.find((t) => t.id === testId)?.totalMarks ?? 240;
  return { count: rows.length, marksLost, score: total - marksLost };
}

/**
 * @param {import('./profile.js').ErrorProfile} profile
 * @param {string} name
 * @returns {string}
 */
function profileAnswer(profile, name) {
  const topTopic = profile.byTopic[0];
  return (
    `${name} (${profile.studentId}): ${profile.totalMistakes} mistakes, ` +
    `${profile.totalMarksLost} marks lost (${profile.avgMarksLostPerMistake} per mistake). ` +
    `Top error type: ${ERROR_TYPE_LABELS[profile.topType] ?? profile.topType} — ` +
    `${profile.byType[profile.topType]?.count ?? 0} mistakes ` +
    `(${profile.topTypeSharePct}%), ${profile.topTypeMarksLost} marks lost. ` +
    (topTopic
      ? `Top topic: ${topTopic.topic} (${topTopic.subject}) — ${topTopic.count} mistakes, ${topTopic.marksLost} marks lost.`
      : 'No topic stands out yet.')
  );
}

/**
 * Teacher feedback for the resolved student.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @param {{ id: string, name: string, grade: string }[]} students
 * @param {ChatOptions} options
 * @returns {string | null}
 */
function feedbackAnswer(q, data, scope, students, options) {
  if (!has(q, 'feedback', 'teacher said', 'teacher say', 'teacher told', 'what did the teacher')) {
    return null;
  }
  if (scope.blocked) return privacyRedirect(scope.role);
  if (!scope.student) {
    if (scope.role === 'student' || scope.role === 'parent') return unlinkedMessage(scope.role);
    // A teacher asking without naming a student gets the latest notes
    // across the class instead of nothing.
    const list = (options.feedback ?? []).filter((f) => scope.visibleIds.includes(f.studentId));
    if (list.length === 0) return 'No teacher feedback has been written yet.';
    const latest = list.slice(0, 2);
    return (
      'Latest teacher feedback: ' +
      latest
        .map(
          (f) =>
            `${studentById(f.studentId, students).name} — ${f.teacherName} (${shortDate(f.createdAt)}): ${f.body}`
        )
        .join(' ')
    );
  }
  const rows = feedbackForStudent(options.feedback ?? [], scope.student.id);
  if (rows.length === 0) {
    return `No teacher feedback has been written for ${scope.student.name} yet.`;
  }
  const latest = rows.slice(0, 2);
  return (
    `Teacher feedback for ${scope.student.name}: ` +
    latest
      .map((f) => `${f.teacherName} (${shortDate(f.createdAt)}): ${f.body}`)
      .join(' ')
  );
}

/**
 * What the resolved student should practise, from their real fix plan.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function recommendAnswer(q, data, scope) {
  if (
    !has(
      q,
      'what should',
      'practise',
      'practice',
      'focus on',
      'how do i improve',
      'how to improve',
      'what to work on',
      'how can i improve'
    )
  ) {
    return null;
  }
  if (scope.blocked) return privacyRedirect(scope.role);
  if (!scope.student) {
    if (scope.role === 'student' || scope.role === 'parent') return unlinkedMessage(scope.role);
    return 'Name a student first — for example, "What should Aarav practise?"';
  }
  const profile = errorProfile(data.mistakes, scope.student.id);
  const plan = fixPlan(profile, data.mistakes);
  const first = plan.steps[0];
  if (!first) return `${scope.student.name} has no mistakes recorded, so there is nothing to practise yet.`;
  return (
    `${scope.student.name} should start with ${first.focus}: ` +
    `${ERROR_TYPE_LABELS[first.errorType] ?? first.errorType}, ${first.mistakes} mistakes, ` +
    `${first.marksLost} marks lost. ${first.sessionsPerWeek} sessions a week for ${first.weeks} weeks ` +
    `recovers about ${num(first.estimatedRecovery)} marks at 70%. ` +
    `In total, ${plan.totalRecoverable} marks are recoverable.`
  );
}

/**
 * Weak subjects / biggest weakness for the resolved student (or the
 * class, for a teacher asking without naming a student).
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function weaknessAnswer(q, data, scope) {
  if (!has(q, 'weak subject', 'weakest', 'biggest weakness', 'worst at', 'where do i lose', 'where does')) {
    return null;
  }
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) {
    const profile = errorProfile(data.mistakes, scope.student.id);
    const subjects = subjectBreakdown(data.mistakes, scope.student.id).slice(0, 3);
    const topTopic = profile.byTopic[0];
    const lines = subjects.map((s) => `${s.subject} — ${s.count} mistakes, ${s.marksLost} marks lost`);
    return (
      `${scope.student.name}'s weak subjects: ${lines.join('; ')}. ` +
      (topTopic
        ? `Biggest weakness: ${topTopic.topic} (${topTopic.subject}) — ${topTopic.count} mistakes, ${topTopic.marksLost} marks lost. `
        : '') +
      `Top error type: ${ERROR_TYPE_LABELS[profile.topType] ?? profile.topType} (${profile.topTypeMarksLost} marks lost).`
    );
  }
  if (scope.role === 'student' || scope.role === 'parent') return unlinkedMessage(scope.role);
  const classSubjects = SUBJECTS.map((subject) => {
    const ms = data.mistakes.filter((m) => m.subject === subject);
    return {
      subject,
      count: ms.length,
      marksLost: ms.reduce((s, m) => s + m.marksLost, 0)
    };
  })
    .sort((a, b) => b.marksLost - a.marksLost)
    .slice(0, 3);
  return (
    `Weakest subjects in the class: ${classSubjects
      .map((s) => `${s.subject} — ${s.count} mistakes, ${s.marksLost} marks lost`)
      .join('; ')}. Biggest weakness: ${data.kpis.topTopic} — ${data.kpis.topTopicMarksLost} marks lost.`
  );
}

/**
 * Mistakes the resolved student keeps repeating (topics with 3+
 * mistakes), or the class repeat topics for a teacher.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function repeatAnswer(q, data, scope) {
  if (!has(q, 'repeat', 'repeated', 'keep making', 'again and again', 'same mistake')) {
    return null;
  }
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) {
    const profile = errorProfile(data.mistakes, scope.student.id);
    const repeats = profile.byTopic.filter((t) => t.count >= 3);
    if (repeats.length === 0) {
      return `${scope.student.name} has no topic with 3 or more repeated mistakes.`;
    }
    return (
      `${scope.student.name} keeps repeating: ${repeats
        .map((t) => `${t.topic} (${t.subject}) — ${t.count} mistakes, ${t.marksLost} marks lost`)
        .join('; ')}.`
    );
  }
  if (scope.role === 'student' || scope.role === 'parent') return unlinkedMessage(scope.role);
  const repeats = data.classProfile.byTopic.filter((t) => t.count >= 3);
  if (repeats.length === 0) return 'No topic is repeated 3 or more times in the class.';
  return (
    `Repeated topics in the class: ${repeats
      .map((t) => `${t.topic} (${t.subject}) — ${t.count} mistakes`)
      .join('; ')}. ${data.kpis.repeatTopicCount} repeat topics in total.`
  );
}

/**
 * How the resolved student did in one test, or all their test scores.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function testAnswer(q, data, scope) {
  const test = findTest(q);
  const wantsScores = has(q, 'test score', 'scores', 'how did', 'how was', 'result');
  if (!test && !wantsScores) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) {
    // Local capture: the narrowing on scope.student does not survive
    // inside the arrow function below.
    const student = scope.student;
    if (test) {
      const row = testScore(data.mistakes, student.id, test.id);
      const total = test.totalMarks;
      return (
        `${student.name} in ${test.name}: ${row.score}/${total} ` +
        `(${row.count} mistakes, ${row.marksLost} marks lost).`
      );
    }
    // "my total score" is a total, not the per-test list — let the
    // score answer handle it.
    if (has(q, 'total')) return null;
    const scores = TESTS.map((t) => {
      const row = testScore(data.mistakes, student.id, t.id);
      return `${t.name} ${row.score}/${t.totalMarks}`;
    });
    return `${student.name}'s test scores: ${scores.join(', ')}.`;
  }
  if (scope.role === 'student' || scope.role === 'parent') return unlinkedMessage(scope.role);
  if (test) {
    const rows = data.mistakes.filter((m) => m.testId === test.id);
    const marks = rows.reduce((s, m) => s + m.marksLost, 0);
    return `${test.name}: ${rows.length} mistakes, ${marks} marks lost across the class.`;
  }
  return null;
}

/**
 * Total score for the resolved student across all tests.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function scoreAnswer(q, data, scope) {
  if (!has(q, 'score', 'total marks', 'marks scored')) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  if (!scope.student) {
    if (scope.role === 'student' || scope.role === 'parent') return unlinkedMessage(scope.role);
    return null;
  }
  const profile = errorProfile(data.mistakes, scope.student.id);
  const total = TOTAL_POSSIBLE_MARKS - profile.totalMarksLost;
  return (
    `${scope.student.name}'s total score: ${num(total)}/${TOTAL_POSSIBLE_MARKS} ` +
    `(${profile.totalMarksLost} marks lost from ${profile.totalMistakes} mistakes).`
  );
}

/**
 * Is the resolved student improving across tests?
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function progressAnswer(q, data, scope) {
  if (!has(q, 'trend', 'improv', 'progress', 'getting better', 'getting worse', 'over time')) {
    return null;
  }
  if (scope.blocked) return privacyRedirect(scope.role);
  if (!scope.student) return null;
  // Local capture: the narrowing on scope.student does not survive
  // inside the arrow function below.
  const student = scope.student;
  const perTest = TESTS.map((t) => ({
    name: t.name,
    ...testScore(data.mistakes, student.id, t.id)
  }));
  const first = perTest[0];
  const last = perTest[perTest.length - 1];
  if (!first || !last) return null;
  const verdict =
    last.marksLost < first.marksLost
      ? 'improving'
      : last.marksLost > first.marksLost
        ? 'getting worse'
        : 'steady';
  return (
    `${scope.student.name}'s marks lost per test: ${perTest
      .map((t) => `${t.name} ${t.marksLost}`)
      .join(', ')}. ${verdict === 'improving' ? 'Improving' : verdict === 'getting worse' ? 'Getting worse' : 'Steady'} — ` +
    `${first.name} ${first.marksLost} marks lost, latest ${last.name} ${last.marksLost} marks lost.`
  );
}

/**
 * One student in one subject — the entered detail, not the class total.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function studentSubjectAnswer(q, data, scope) {
  void q;
  if (!scope.student || !scope.subject) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  // Local captures: the narrowing does not survive inside the arrow
  // function below.
  const student = scope.student;
  const subject = scope.subject;
  const rows = data.mistakes.filter(
    (m) => m.studentId === student.id && m.subject === subject
  );
  const marks = rows.reduce((s, m) => s + m.marksLost, 0);
  const byTopic = new Map();
  for (const m of rows) {
    const t = byTopic.get(m.topic) ?? { count: 0, marksLost: 0 };
    t.count += 1;
    t.marksLost += m.marksLost;
    byTopic.set(m.topic, t);
  }
  const top = [...byTopic.entries()].sort((a, b) => b[1].marksLost - a[1].marksLost)[0];
  const byType = new Map();
  for (const m of rows) {
    const t = byType.get(m.type) ?? { count: 0, marksLost: 0 };
    t.count += 1;
    t.marksLost += m.marksLost;
    byType.set(m.type, t);
  }
  const topType = [...byType.entries()].sort((a, b) => b[1].marksLost - a[1].marksLost)[0];
  return (
    `${student.name} in ${subject}: ${rows.length} mistakes, ${marks} marks lost. ` +
    (top ? `Top topic: ${top[0]} — ${top[1].count} mistakes, ${top[1].marksLost} marks lost. ` : '') +
    (topType
      ? `Top error type here: ${ERROR_TYPE_LABELS[topType[0]] ?? topType[0]} — ${topType[1].marksLost} marks lost.`
      : '')
  );
}

/**
 * One student on one topic — the entered detail, not the class total.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function studentTopicAnswer(q, data, scope) {
  void q;
  if (!scope.student || !scope.topic) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  // Local captures: the narrowing does not survive inside the arrow
  // function below.
  const student = scope.student;
  const topic = scope.topic;
  const rows = data.mistakes.filter(
    (m) => m.studentId === student.id && m.topic === topic.topic
  );
  const marks = rows.reduce((s, m) => s + m.marksLost, 0);
  const tests = [...new Set(rows.map((m) => testName(m.testId)))];
  return (
    `${student.name} — ${topic.topic} (${topic.subject}): ` +
    `${rows.length} mistakes, ${marks} marks lost. ` +
    (tests.length > 0 ? `Seen in: ${tests.join(', ')}.` : 'Not seen in any test yet.')
  );
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function fixPlanAnswer(q, data, scope, students = STUDENTS) {
  if (!has(q, 'fix plan', 'plan to fix', 'how to fix', 'how do i fix')) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  if (!scope.student && (scope.role === 'student' || scope.role === 'parent')) {
    return unlinkedMessage(scope.role);
  }
  const visibleProfiles = data.profiles.filter((p) => scope.visibleIds.includes(p.studentId));
  if (visibleProfiles.length === 0) return 'No students are assigned to you yet.';
  const worst = visibleProfiles.reduce((a, b) => (b.totalMarksLost > a.totalMarksLost ? b : a));
  const student = scope.student ?? studentById(worst.studentId, students);
  const profile = errorProfile(data.mistakes, student.id);
  const plan = fixPlan(profile, data.mistakes);
  const steps = plan.steps
    .slice(0, 3)
    .map(
      (s) =>
        `Step ${s.rank}: ${s.focus} — ${ERROR_TYPE_LABELS[s.errorType] ?? s.errorType}, ` +
        `${s.mistakes} mistakes, ${s.marksLost} marks lost, recovers ${num(s.estimatedRecovery)} marks at 70% (${s.sessionsPerWeek} sessions/week × ${s.weeks} weeks)`
    );
  return `Fix plan for ${student.name}: ${plan.totalRecoverable} marks recoverable in total. ${steps.join('; ')}.`;
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function simulationAnswer(q, data, scope, students = STUDENTS) {
  if (!has(q, 'what if', 'simulat', 'fixes', 'fixed', 'fixing')) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  const student = scope.student ?? findStudent(q, students);
  const type = findErrorType(q);
  if (!student || !type) return null;
  const sim = simulateFix(data.mistakes, student.id, type);
  return (
    `If ${student.name} fixes ${ERROR_TYPE_LABELS[type] ?? type} errors at 70%: ` +
    `${sim.mistakesOfType} mistakes cost ${sim.marksLostOfType} marks, ` +
    `${num(sim.recoverable)} marks recoverable. Score ${num(sim.currentScore)} → ` +
    `${num(sim.projectedScore)} / ${TOTAL_POSSIBLE_MARKS} ` +
    `(${sim.currentScorePct}% → ${sim.projectedScorePct}%).`
  );
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function compareAnswer(q, data, scope, students = STUDENTS) {
  if (!has(q, 'compare', 'vs class', 'versus', 'against the class')) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  const student = scope.student ?? findStudent(q, students);
  if (!student) return null;
  const c = compareStudent(data.mistakes, student.id, students);
  return (
    `${student.name} is ranked ${c.rank} of ${c.totalStudents} ` +
    `(rank 1 = fewest marks lost): ${c.totalMistakes} mistakes, ${c.totalMarksLost} marks lost ` +
    `vs class average ${c.classAvgMistakes} mistakes and ${c.classAvgMarksLost} marks lost.`
  );
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function studentAnswer(q, data, scope) {
  if (scope.blocked) return privacyRedirect(scope.role);
  const student = scope.student;
  if (!student) return null;
  // A signed-in student/parent always has a resolved student (themselves
  // or their child), so a bare profile answer must only fire when the
  // question actually asks for a profile — a name typed in, or words
  // like "profile" / "my marks". Otherwise a question like
  // "conceptual errors" would be swallowed by the profile answer
  // instead of reaching the error-type answer.
  const asksProfile =
    scope.studentExplicit ||
    has(q, 'profile', 'about me', 'who am i', 'my name', 'my details', 'my marks', 'my performance', 'my report');
  if (!asksProfile) return null;
  return profileAnswer(errorProfile(data.mistakes, student.id), student.name);
}

/**
 * Who loses the fewest marks — teacher-only.
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function bestStudentAnswer(q, data, scope, students = STUDENTS) {
  if (!has(q, 'fewest', 'least marks', 'best student', 'loses the least', 'lowest marks lost')) {
    return null;
  }
  if (scope.role === 'student' || scope.role === 'parent') return privacyRedirect(scope.role);
  const best = [...data.profiles].sort((a, b) => a.totalMarksLost - b.totalMarksLost)[0];
  if (!best) return null;
  const name = students.find((s) => s.id === best.studentId)?.name ?? best.studentId;
  return `${name} loses the fewest marks: ${best.totalMarksLost} marks from ${best.totalMistakes} mistakes.`;
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function worstStudentAnswer(q, data, scope, students = STUDENTS) {
  if (!has(q, 'worst', 'loses the most', 'most marks', 'biggest loser', 'struggling most')) {
    return null;
  }
  if (scope.role === 'student' || scope.role === 'parent') return privacyRedirect(scope.role);
  const worst = [...data.profiles].sort((a, b) => b.totalMarksLost - a.totalMarksLost)[0];
  if (!worst) return null;
  const name = students.find((s) => s.id === worst.studentId)?.name ?? worst.studentId;
  return (
    `${name} loses the most marks: ${worst.totalMarksLost} marks from ${worst.totalMistakes} mistakes. ` +
    `Top error type: ${ERROR_TYPE_LABELS[worst.topType] ?? worst.topType} (${worst.topTypeMarksLost} marks).`
  );
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function errorTypeAnswer(q, data, scope, students = STUDENTS) {
  const type = findErrorType(q);
  if (!type) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) {
    const profile = errorProfile(data.mistakes, scope.student.id);
    const row = profile.byType[type] ?? { count: 0, marksLost: 0 };
    return (
      `${ERROR_TYPE_LABELS[type] ?? type} errors for ${scope.student.name}: ` +
      `${row.count} mistakes, ${row.marksLost} marks lost.`
    );
  }
  const row = data.classProfile.byType[type] ?? { count: 0, marksLost: 0, sharePct: 0 };
  const worst = [...data.profiles].sort(
    (a, b) => (b.byType[type]?.marksLost ?? 0) - (a.byType[type]?.marksLost ?? 0)
  )[0];
  const worstName = worst
    ? (students.find((s) => s.id === worst.studentId)?.name ?? worst.studentId)
    : '—';
  const worstMarks = worst?.byType[type]?.marksLost ?? 0;
  const worstCount = worst?.byType[type]?.count ?? 0;
  return (
    `${ERROR_TYPE_LABELS[type] ?? type} errors: ${row.count} mistakes, ${row.marksLost} marks lost ` +
    `(${row.sharePct}% of all mistakes). Worst student: ${worstName} — ${worstCount} mistakes, ${worstMarks} marks lost.`
  );
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function subjectAnswer(q, data, scope) {
  const subject = findSubject(q);
  if (!subject) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) return studentSubjectAnswer(q, data, scope);
  const rows = data.mistakes.filter((m) => m.subject === subject);
  const marks = rows.reduce((s, m) => s + m.marksLost, 0);
  const byTopic = new Map();
  for (const m of rows) {
    const t = byTopic.get(m.topic) ?? { count: 0, marksLost: 0 };
    t.count += 1;
    t.marksLost += m.marksLost;
    byTopic.set(m.topic, t);
  }
  const top = [...byTopic.entries()].sort((a, b) => b[1].marksLost - a[1].marksLost)[0];
  return (
    `${subject}: ${rows.length} mistakes, ${marks} marks lost across ${data.kpis.totalStudents} students. ` +
    (top ? `Top topic: ${top[0]} — ${top[1].count} mistakes, ${top[1].marksLost} marks lost.` : '')
  );
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function topicAnswer(q, data, scope) {
  const found = findTopic(q);
  if (!found) return null;
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) return studentTopicAnswer(q, data, scope);
  const rows = data.mistakes.filter((m) => m.topic === found.topic);
  const marks = rows.reduce((s, m) => s + m.marksLost, 0);
  return `${found.topic} (${found.subject}): ${rows.length} mistakes, ${marks} marks lost across the class.`;
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function trendAnswer(q, data, scope) {
  if (!has(q, 'trend', 'over time', 'per test', 'by test', 'getting better', 'getting worse')) {
    return null;
  }
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) return progressAnswer(q, data, scope);
  const lines = data.trend.map((t) => `${testName(t.testId)} (${t.testId}) ${t.marksLost}`);
  const worst = [...data.trend].sort((a, b) => b.marksLost - a.marksLost)[0];
  return (
    `Marks lost per test: ${lines.join(', ')}. ` +
    (worst ? `Worst test: ${testName(worst.testId)} with ${worst.marksLost} marks lost.` : '')
  );
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {ReturnType<typeof resolveScope>} scope
 * @returns {string | null}
 */
function summaryAnswer(q, data, scope) {
  if (!has(q, 'summary', 'overview', 'class', 'how are we', 'how is the class', 'total')) {
    return null;
  }
  if (scope.blocked) return privacyRedirect(scope.role);
  if (scope.student) {
    return profileAnswer(errorProfile(data.mistakes, scope.student.id), scope.student.name);
  }
  if (scope.role === 'student' || scope.role === 'parent') return unlinkedMessage(scope.role);
  const { kpis, classProfile } = data;
  return (
    `Class of ${kpis.totalStudents} students: ${kpis.totalMistakes} mistakes, ` +
    `${kpis.totalMarksLost} marks lost (${kpis.avgMarksLostPerStudent} per student, ` +
    `${kpis.avgMistakesPerStudent} mistakes each). Top error type: ` +
    `${ERROR_TYPE_LABELS[kpis.topErrorType] ?? kpis.topErrorType} — ` +
    `${kpis.topErrorTypeMarksLost} marks lost. Top topic: ${kpis.topTopic} — ` +
    `${kpis.topTopicMarksLost} marks lost. ${kpis.repeatTopicCount} repeat topics (3+ mistakes each). ` +
    `Class top type share: ${classProfile.topTypeSharePct}%.`
  );
}

/**
 * Honest engine fallback: shown when a question references student
 * data but matches no engine intent. It never invents numbers, and
 * it is never replaced by an AI answer (see routeChatQuestion).
 */
export const CHAT_FALLBACK_TEXT =
  'No match in the student records for that. Try asking about a student ("Aarav Sharma"), ' +
  'a subject ("Mathematics"), a topic ("Algebra"), your own weak subjects ("my weak subjects"), ' +
  'a test ("my Pre-Board score"), or what to practise. ' +
  'You can also ask any general question, like "explain photosynthesis" or "how do I make roti?".';

/**
 * The deterministic engine answer for a question, or null when no
 * engine intent matches. This is the clean matched/unmatched signal
 * the hybrid routing needs; answerQuestion below keeps its original
 * string-only shape for existing callers and tests.
 * @param {string} q normalized question
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} students
 * @param {ChatOptions} options
 * @returns {string | null}
 */
function matchedEngineAnswer(q, data, students, options) {
  const scope = resolveScope(q, data, students, options);
  const who = scope.student ? scope.student.name : null;
  // Greeting only when the message is just a greeting — "hello, how
  // do I make roti?" is a question, not a greeting.
  if (!q || /^(hi|hello|hey|namaste)( there| friend| everyone| all)?$/.test(q)) {
    if (who) {
      return `Hello ${who}! Ask about your weak subjects, your test scores, what to practise, or your teacher's feedback — or ask any general question, like "explain photosynthesis".`;
    }
    return `Hello! ${data.kpis.totalStudents} students, ${data.kpis.totalMistakes} mistakes, ${data.kpis.totalMarksLost} marks lost (simulated). Ask about a student, a subject, a topic, a fix plan, or a simulation — or ask any general question.`;
  }
  // Help only when asked for help itself — "help me write a poem"
  // is a writing request, not a request for the help text.
  if (q === 'help' || q === 'help me' || /^what can you (do|answer|help)\b/.test(q)) {
    if (scope.role === 'student' || scope.role === 'parent') {
      return 'Try: "my weak subjects", "my Pre-Board score", "what should I practise?", "what did the teacher say about me?", "am I improving?", "my repeated mistakes" — or any general question, like "explain photosynthesis" or "how do I make roti?".';
    }
    return 'Try: "Aarav Sharma", "Who loses the most marks?", "Fix plan for Diya", "Compare Aarav", "What if Aarav fixes conceptual errors?", "Mathematics", "Algebra", "Trend" — or any general question, like "explain photosynthesis".';
  }
  return (
    feedbackAnswer(q, data, scope, students, options) ??
    recommendAnswer(q, data, scope) ??
    weaknessAnswer(q, data, scope) ??
    repeatAnswer(q, data, scope) ??
    testAnswer(q, data, scope) ??
    studentSubjectAnswer(q, data, scope) ??
    studentTopicAnswer(q, data, scope) ??
    scoreAnswer(q, data, scope) ??
    progressAnswer(q, data, scope) ??
    fixPlanAnswer(q, data, scope, students) ??
    simulationAnswer(q, data, scope, students) ??
    compareAnswer(q, data, scope, students) ??
    bestStudentAnswer(q, data, scope, students) ??
    worstStudentAnswer(q, data, scope, students) ??
    studentAnswer(q, data, scope) ??
    errorTypeAnswer(q, data, scope, students) ??
    subjectAnswer(q, data, scope) ??
    topicAnswer(q, data, scope) ??
    trendAnswer(q, data, scope) ??
    summaryAnswer(q, data, scope) ??
    null
  );
}

/**
 * @param {string} question
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} [students] roster
 *   to answer about — defaults to the seeded STUDENTS, so existing
 *   callers (and the demo) are unchanged. Connected mode passes the
 *   roster loaded from Supabase.
 * @param {ChatOptions} [options] signed-in profile, feedback, and the
 *   conversation memory so follow-ups resolve to the same student.
 * @returns {string}
 */
export function answerQuestion(question, data, students = STUDENTS, options = {}) {
  return matchedEngineAnswer(normalize(question), data, students, options) ?? CHAT_FALLBACK_TEXT;
}

// ---------------------------------------------------------------------------
// Hybrid routing: student-data questions stay on the deterministic
// engine; clearly-general questions go to the real AI.
//
// Routing rule (routeChatQuestion), in order:
// 1. The question references student/class data (referencesStudentData:
//    a roster name/id, a test name, or class/marks/score/mistake/
//    feedback/teacher/test/student keywords, "my ..." school-data
//    phrasing, or a pronoun pointing at the conversation's student)
//    -> ENGINE, always. A matched intent answers with exact numbers
//    and role privacy; an unmatched one gets the honest engine
//    fallback/redirect. It NEVER goes to the AI, so the AI can never
//    invent a student's marks, feedback, or record.
// 2. The question is clearly general (isClearlyGeneralQuestion:
//    explain/what is/how do/write/recipe/...) -> AI, even when an
//    over-broad engine substring ("what should", "how did", "total",
//    a bare subject/topic name inside the sentence) would otherwise
//    swallow it as a data answer. Rule 1 runs first, so a general
//    phrasing about data ("how many marks did I lose?") stays engine.
// 3. An engine intent matches (bare subject/topic/error type,
//    greeting, help, ...) -> ENGINE, exactly as before.
// 4. Nothing matches and nothing references student data -> AI
//    ("photosynthesis", "roti recipe", "tell me a joke").
// When in doubt the detector errs toward the engine (rule 1): e.g.
// "what is a litmus test?" and "what is a class in Python?" get the
// engine fallback rather than an AI answer. General questions are
// standalone — no conversation history and no student data are sent
// to the AI — so a general follow-up can never leak a data intent.
// ---------------------------------------------------------------------------

/**
 * School-data keywords/phrasings. Matched against the normalized
 * question (lowercase, punctuation removed: "my child's" arrives as
 * "my child s"). Deliberately conservative: a false positive only
 * costs an engine fallback, a false negative could let the AI
 * invent student data.
 */
const DATA_REFERENCE_PATTERNS = [
  /\bmarks\b/,
  /\bmark lost\b/,
  /\bscores?\b/,
  /\bscored\b/,
  /\bmistakes?\b/,
  /\bfeedback\b/,
  /\bteachers?\b/,
  /\btests?\b/,
  /\bpre board\b/,
  /\bmid term\b/,
  /\bclass\b/,
  /\bclassroom\b/,
  /\bstudents?\b/,
  /\bpupils?\b/,
  /\bmy child\b/,
  /\bour child\b/,
  /\bmy son\b/,
  /\bmy daughter\b/,
  /\bthat student\b/,
  /\bthat child\b/,
  /\bgrades\b/,
  /\branked\b/,
  /\b(my|his|her|their) (rank|results?|exams?|grades?|progress|trend|performance|profile|report|attendance|name)\b/,
  /\b(exam|test|class) results?\b/,
  /\battendance\b/,
  /\breport card\b/,
  /\bweak (subjects?|topics?|areas?)\b/,
  /\bweakest\b/,
  /\bbiggest weakness\b/,
  /\bfix plan\b/,
  /\berror types?\b/,
  /\b(conceptual|careless|misreading) errors\b/,
  /\btime pressure errors\b/,
  /\bwhat should (i|we) (practise|practice|focus on|work on|study|revise)\b/,
  /\bwhat to (practise|practice)\b/,
  /\bshould i (practise|practice|focus)\b/,
  /\bhow (do|can) i improve( myself| my (marks|performance|grades|scores?))?$/,
  /\bhow to improve( my (marks|performance|grades|scores?))?$/,
  /\b(am i|is he|is she) (improving|getting better|getting worse|doing)\b/,
  /\bhow (am i|is he|is she|are we) doing\b/,
  /\bhow did (i|he|she|we) do\b/,
  /\bwhere (do|does) (i|he|she|we|they) lose\b/,
  /\bwho (loses|lost) the (most|fewest|least)\b/,
  /\bcompare (me|him|her|them)\b/,
  /\bvs class\b/,
  /\bagainst the class\b/,
  /\bwhat if (i|he|she|we) fix\b/,
  /\bsimulat(e|ion) (fix|fixing)\b/,
  /\bmy (weak|performance|profile|report|progress|trend)\b/
];

/**
 * Does this question reference student/class data? Roster names/ids
 * and test names count, as do the keyword patterns above and a
 * pronoun ("his", "her", ...) pointing at the student this
 * conversation already talked about.
 * @param {string} question
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @param {ChatOptions} [options]
 * @returns {boolean}
 */
export function referencesStudentData(question, students = STUDENTS, options = {}) {
  const q = normalize(question);
  if (!q) return false;
  if (findStudent(q, students)) return true;
  if (findTest(q)) return true;
  if (options.context?.studentId && pronounRefers(q)) return true;
  return DATA_REFERENCE_PATTERNS.some((pattern) => pattern.test(q));
}

/**
 * Clearly-general phrasings: concept explanations, general
 * knowledge, cooking, writing help, homework-style solving. Only
 * consulted after referencesStudentData has said no, so data
 * questions phrased generally ("how many marks...?") never reach it.
 */
const GENERAL_QUESTION_PATTERNS = [
  /^(please )?(explain|describe|define|teach me|tell me about|give me|list|name|write|compose|draft|create|make|cook|bake|prepare|summarize|summarise|translate|solve|calculate|compare)\b/,
  /\bwhat (is|are|was|were|does|do|did|happens|causes)\b/,
  /\bwho (is|was|are|were|wrote|invented|discovered|founded|painted|composed)\b/,
  /\bwhen (is|was|did|does|do)\b/,
  /\bwhere (is|are|was|were|does|did|do)\b/,
  /\bwhy (is|are|does|do|did|was|were)\b/,
  /\bhow (do|does|did|can|could|to|many|much|long|far|old|tall)\b/,
  /\b(recipes?|ingredients)\b/,
  /\b(essay|poem|story|letter|paragraph) (on|about|for)\b/,
  /\bmeaning of\b/,
  /\bdifference between\b/,
  /\bexamples? of\b/,
  /\bwhat should i (cook|eat|wear|do|read|watch|buy|choose|learn|take)\b/,
  /\bcan you (help|write|explain|tell|give|make|solve|translate|summarize|summarise)\b/,
  /\bhelp me (write|understand|learn|solve|cook|make|prepare|study|revise)\b/,
  /\btips (for|to|on)\b/,
  /\bpractice (questions|problems|exercises)\b/,
  /\bhomework\b/,
  /\b(joke|riddle|quiz me)\b/,
  /\b(summary|overview) of\b/
];

/**
 * @param {string} question
 * @returns {boolean} whether the phrasing is clearly a general
 *   question rather than a student-data lookup
 */
export function isClearlyGeneralQuestion(question) {
  const q = normalize(question);
  if (!q) return false;
  return GENERAL_QUESTION_PATTERNS.some((pattern) => pattern.test(q));
}

/**
 * @typedef {{ route: 'engine', text: string, matched: boolean } | { route: 'ai', text: null, matched: false }} ChatRoute
 */

/**
 * Decide where a chatbot question is answered. Engine routes carry
 * the exact deterministic text (matched intent, privacy redirect,
 * or honest fallback with matched=false); AI routes carry no text —
 * the component builds the general-assistant prompt (zero student
 * data) and calls the AI. See the routing rule above.
 * @param {string} question
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @param {ChatOptions} [options]
 * @returns {ChatRoute}
 */
export function routeChatQuestion(question, data, students = STUDENTS, options = {}) {
  const q = normalize(question);
  if (q && !referencesStudentData(question, students, options)) {
    if (isClearlyGeneralQuestion(question)) {
      return { route: 'ai', text: null, matched: false };
    }
    const matched = matchedEngineAnswer(q, data, students, options);
    if (matched !== null) return { route: 'engine', text: matched, matched: true };
    return { route: 'ai', text: null, matched: false };
  }
  const matched = matchedEngineAnswer(q, data, students, options);
  return {
    route: 'engine',
    text: matched ?? CHAT_FALLBACK_TEXT,
    matched: matched !== null
  };
}

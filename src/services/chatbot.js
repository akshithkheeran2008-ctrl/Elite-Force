/**
 * Elite Force Assistant — deterministic chatbot brain.
 *
 * Answers are computed from the live engine analysis (simulated data), never
 * hardcoded verdicts. No external AI service or API key is used, so the
 * chatbot works offline and every number can be traced to the engine.
 */

import { ERROR_TYPE_LABELS, STUDENTS, SUBJECTS, TOPICS, testName } from '../data/index.js';
import {
  compareStudent,
  errorProfile,
  fixPlan,
  simulateFix,
  TOTAL_POSSIBLE_MARKS
} from './index.js';

/**
 * @typedef {Object} ChatData
 * @property {import('./profile.js').ClassifiedMistake[]} mistakes
 * @property {import('./profile.js').ErrorProfile[]} profiles
 * @property {import('./profile.js').ErrorProfile} classProfile
 * @property {{ totalStudents: number, totalMistakes: number, totalMarksLost: number, avgMarksLostPerStudent: number, avgMistakesPerStudent: number, topErrorType: string, topErrorTypeMarksLost: number, topTopic: string, topTopicMarksLost: number, repeatTopicCount: number }} kpis
 * @property {{ testId: string, count: number, marksLost: number }[]} trend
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

export const CHAT_SUGGESTIONS = [
  'Aarav Sharma profile',
  'Who loses the most marks?',
  'Fix plan for Diya',
  'Compare Aarav',
  'What if Aarav fixes conceptual errors?',
  'Mathematics'
];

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
 * @param {string} q
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function fixPlanAnswer(q, data, students = STUDENTS) {
  if (!has(q, 'fix plan', 'plan to fix', 'how to fix', 'how do i fix')) return null;
  const worst = data.profiles.reduce((a, b) => (b.totalMarksLost > a.totalMarksLost ? b : a));
  const student = findStudent(q, students) ?? studentById(worst.studentId, students);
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
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function simulationAnswer(q, data, students = STUDENTS) {
  if (!has(q, 'what if', 'simulat', 'fixes', 'fixed', 'fixing')) return null;
  const student = findStudent(q, students);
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
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function compareAnswer(q, data, students = STUDENTS) {
  if (!has(q, 'compare', 'vs class', 'versus', 'against the class')) return null;
  const student = findStudent(q, students);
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
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function studentAnswer(q, data, students = STUDENTS) {
  const student = findStudent(q, students);
  if (!student) return null;
  return profileAnswer(errorProfile(data.mistakes, student.id), student.name);
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function worstStudentAnswer(q, data, students = STUDENTS) {
  if (!has(q, 'worst', 'loses the most', 'most marks', 'biggest loser', 'struggling most')) {
    return null;
  }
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
 * @param {{ id: string, name: string, grade: string }[]} [students]
 * @returns {string | null}
 */
function errorTypeAnswer(q, data, students = STUDENTS) {
  const type = findErrorType(q);
  if (!type) return null;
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
 * @returns {string | null}
 */
function subjectAnswer(q, data) {
  const subject = findSubject(q);
  if (!subject) return null;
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
 * @returns {string | null}
 */
function topicAnswer(q, data) {
  const found = findTopic(q);
  if (!found) return null;
  const rows = data.mistakes.filter((m) => m.topic === found.topic);
  const marks = rows.reduce((s, m) => s + m.marksLost, 0);
  return `${found.topic} (${found.subject}): ${rows.length} mistakes, ${marks} marks lost across the class.`;
}

/**
 * @param {string} q
 * @param {ChatData} data
 * @returns {string | null}
 */
function trendAnswer(q, data) {
  if (!has(q, 'trend', 'over time', 'per test', 'by test', 'getting better', 'getting worse')) {
    return null;
  }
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
 * @returns {string | null}
 */
function summaryAnswer(q, data) {
  if (!has(q, 'summary', 'overview', 'class', 'how are we', 'how is the class', 'total')) {
    return null;
  }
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
 * @param {string} question
 * @param {ChatData} data
 * @param {{ id: string, name: string, grade: string }[]} [students] roster
 *   to answer about — defaults to the seeded STUDENTS, so existing
 *   callers (and the demo) are unchanged. Connected mode passes the
 *   roster loaded from Supabase.
 * @returns {string}
 */
export function answerQuestion(question, data, students = STUDENTS) {
  const q = normalize(question);
  if (!q || /^(hi|hello|hey|namaste)\b/.test(q)) {
    return `Hello! ${data.kpis.totalStudents} students, ${data.kpis.totalMistakes} mistakes, ${data.kpis.totalMarksLost} marks lost (simulated). Ask about a student, a subject, a topic, a fix plan, or a simulation.`;
  }
  if (has(q, 'help', 'what can you')) {
    return 'Try: "Aarav Sharma", "Who loses the most marks?", "Fix plan for Diya", "Compare Aarav", "What if Aarav fixes conceptual errors?", "Mathematics", "Algebra", "Trend".';
  }
  return (
    fixPlanAnswer(q, data, students) ??
    simulationAnswer(q, data, students) ??
    compareAnswer(q, data, students) ??
    worstStudentAnswer(q, data, students) ??
    studentAnswer(q, data, students) ??
    errorTypeAnswer(q, data, students) ??
    subjectAnswer(q, data) ??
    topicAnswer(q, data) ??
    trendAnswer(q, data) ??
    summaryAnswer(q, data) ??
    'No match. Try asking about a student ("Aarav Sharma"), a subject ("Mathematics"), a topic ("Algebra"), a fix plan, a comparison, or a simulation.'
  );
}

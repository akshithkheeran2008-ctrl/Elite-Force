/**
 * @file Error profiles: per-student (and per-class) breakdowns of a mistake log.
 * Every number here is a count or a sum over the classified log — nothing is
 * estimated or hardcoded.
 */
import { ERROR_TYPES } from '../data/index.js';

/**
 * @typedef {Object} ClassifiedMistake
 * @property {string} id
 * @property {string} studentId
 * @property {string} subject
 * @property {string} testId
 * @property {string} date
 * @property {string} topic
 * @property {string} question
 * @property {number} marksLost
 * @property {number} timeTakenSec
 * @property {number} timeAllocatedSec
 * @property {boolean} rushed
 * @property {boolean} misread
 * @property {boolean} knewConcept
 * @property {boolean} slip
 * @property {string} detail
 * @property {string} type
 */

/** @param {ClassifiedMistake[]} list */
function sumMarks(list) {
  return list.reduce((s, m) => s + m.marksLost, 0);
}

/**
 * @typedef {Object} TypeBreakdown
 * @property {number} count
 * @property {number} marksLost
 * @property {number} sharePct share of this student's mistakes, 0-100
 */

/**
 * @typedef {Object} ErrorProfile
 * @property {string} studentId
 * @property {number} totalMistakes
 * @property {number} totalMarksLost
 * @property {number} avgMarksLostPerMistake
 * @property {Record<string, TypeBreakdown>} byType
 * @property {string} topType
 * @property {number} topTypeMarksLost
 * @property {number} topTypeSharePct
 * @property {{ subject: string, count: number, marksLost: number }[]} bySubject
 * @property {{ topic: string, subject: string, count: number, marksLost: number }[]} byTopic
 * @property {{ topic: string, subject: string, count: number, marksLost: number }[]} repeatTopics topics seen 3+ times
 * @property {{ testId: string, count: number, marksLost: number }[]} perTest
 */

/**
 * Build the error profile for one student (or for the whole class when
 * `studentId` is 'ALL').
 * @param {ClassifiedMistake[]} mistakes classified log
 * @param {string} studentId
 * @returns {ErrorProfile}
 */
export function errorProfile(mistakes, studentId) {
  const mine = studentId === 'ALL' ? mistakes : mistakes.filter((m) => m.studentId === studentId);
  const totalMarksLost = sumMarks(mine);
  /** @type {Record<string, TypeBreakdown>} */
  const byType = {};
  for (const t of ERROR_TYPES) {
    const rows = mine.filter((m) => m.type === t);
    byType[t] = {
      count: rows.length,
      marksLost: sumMarks(rows),
      sharePct: mine.length === 0 ? 0 : Math.round((rows.length / mine.length) * 1000) / 10
    };
  }
  let topType = 'conceptual';
  for (const t of ERROR_TYPES) {
    const row = byType[t] ?? { count: 0, marksLost: 0, sharePct: 0 };
    const topRow = byType[topType] ?? { count: 0, marksLost: 0, sharePct: 0 };
    if (row.marksLost > topRow.marksLost) topType = t;
  }
  /** @type {Record<string, { subject: string, count: number, marksLost: number }>} */
  const subjMap = {};
  /** @type {Record<string, { topic: string, subject: string, count: number, marksLost: number }>} */
  const topicMap = {};
  /** @type {Record<string, { testId: string, count: number, marksLost: number }>} */
  const testMap = {};
  for (const m of mine) {
    const s = subjMap[m.subject] ?? { subject: m.subject, count: 0, marksLost: 0 };
    s.count += 1;
    s.marksLost += m.marksLost;
    subjMap[m.subject] = s;
    const key = `${m.subject} :: ${m.topic}`;
    const tp = topicMap[key] ?? { topic: m.topic, subject: m.subject, count: 0, marksLost: 0 };
    tp.count += 1;
    tp.marksLost += m.marksLost;
    topicMap[key] = tp;
    const tt = testMap[m.testId] ?? { testId: m.testId, count: 0, marksLost: 0 };
    tt.count += 1;
    tt.marksLost += m.marksLost;
    testMap[m.testId] = tt;
  }
  const bySubject = Object.values(subjMap).sort((a, b) => b.marksLost - a.marksLost);
  const byTopic = Object.values(topicMap).sort((a, b) => b.marksLost - a.marksLost);
  const perTest = Object.values(testMap).sort((a, b) => a.testId.localeCompare(b.testId));
  const topRow = byType[topType] ?? { count: 0, marksLost: 0, sharePct: 0 };
  return {
    studentId,
    totalMistakes: mine.length,
    totalMarksLost,
    avgMarksLostPerMistake:
      mine.length === 0 ? 0 : Math.round((totalMarksLost / mine.length) * 100) / 100,
    byType,
    topType,
    topTypeMarksLost: topRow.marksLost,
    topTypeSharePct: topRow.sharePct,
    bySubject,
    byTopic,
    repeatTopics: byTopic.filter((t) => t.count >= 3),
    perTest
  };
}

/**
 * Filter a classified log. 'all' means no filter on that dimension.
 * @param {ClassifiedMistake[]} mistakes
 * @param {{ studentId?: string, subject?: string, testId?: string, type?: string }} filters
 */
export function filterMistakes(mistakes, filters) {
  return mistakes.filter(
    (m) =>
      (filters.studentId === undefined ||
        filters.studentId === 'all' ||
        m.studentId === filters.studentId) &&
      (filters.subject === undefined ||
        filters.subject === 'all' ||
        m.subject === filters.subject) &&
      (filters.testId === undefined || filters.testId === 'all' || m.testId === filters.testId) &&
      (filters.type === undefined || filters.type === 'all' || m.type === filters.type)
  );
}

/**
 * Trend across tests: mistakes and marks lost per test for the whole class.
 * @param {ClassifiedMistake[]} mistakes
 * @returns {{ testId: string, count: number, marksLost: number }[]}
 */
export function trendByTest(mistakes) {
  const profile = errorProfile(mistakes, 'ALL');
  return profile.perTest;
}

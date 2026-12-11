/**
 * @file Engine entry point: classify the log once, then derive every view
 * (profiles, KPIs, trends, audit log) from that one classified log.
 */
import { STUDENTS, studentName } from '../data/index.js';
import { buildAuditLog } from './audit.js';
import { classifyAll } from './classify.js';
import { errorProfile, trendByTest } from './profile.js';

export { sha256, verifyChain, appendAuditEntry, buildAuditLog } from './audit.js';
export { classifyMistake, classifyAll } from './classify.js';
export { errorProfile, filterMistakes, trendByTest } from './profile.js';
export { fixPlan, FIX_RATE } from './fixPlan.js';
export { compareStudent } from './compare.js';
export { simulateFix, simulateAllTypes, TOTAL_POSSIBLE_MARKS } from './simulate.js';

/**
 * Analyse a (raw) mistake log end to end.
 * @param {import('./profile.js').ClassifiedMistake[]} rawMistakes
 */
export function analyseAll(rawMistakes) {
  const mistakes = classifyAll(rawMistakes);
  const profiles = STUDENTS.map((s) => errorProfile(mistakes, s.id));
  const classProfile = errorProfile(mistakes, 'ALL');
  const totalMarksLost = classProfile.totalMarksLost;
  const auditLog = buildAuditLog(
    { totalMistakes: mistakes.length, studentCount: STUDENTS.length },
    profiles.map((p) => ({
      studentId: p.studentId,
      name: studentName(p.studentId),
      totalMistakes: p.totalMistakes,
      totalMarksLost: p.totalMarksLost
    }))
  );
  const byTypeTotals = Object.fromEntries(
    Object.entries(classProfile.byType).map(([t, row]) => [t, row])
  );
  return {
    mistakes,
    profiles,
    classProfile,
    auditLog,
    trend: trendByTest(mistakes),
    kpis: {
      totalStudents: STUDENTS.length,
      totalMistakes: mistakes.length,
      totalMarksLost,
      avgMarksLostPerStudent: Math.round((totalMarksLost / STUDENTS.length) * 10) / 10,
      avgMistakesPerStudent: Math.round((mistakes.length / STUDENTS.length) * 10) / 10,
      topErrorType: classProfile.topType,
      topErrorTypeMarksLost: classProfile.topTypeMarksLost,
      topTopic: classProfile.byTopic[0]?.topic ?? '—',
      topTopicMarksLost: classProfile.byTopic[0]?.marksLost ?? 0,
      repeatTopicCount: classProfile.repeatTopics.length
    },
    byTypeTotals
  };
}

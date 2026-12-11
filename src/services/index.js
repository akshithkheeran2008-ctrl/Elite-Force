/**
 * @file Engine entry point: classify the log once, then derive every view
 * (profiles, KPIs, trends, audit log) from that one classified log.
 */
import { STUDENTS } from '../data/index.js';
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
 * @param {{ id: string, name: string }[]} [students] roster to profile — defaults
 * to the seeded STUDENTS, so existing callers (and the demo) are unchanged.
 * Connected mode passes the roster loaded from Supabase.
 */
export function analyseAll(rawMistakes, students = STUDENTS) {
  const mistakes = classifyAll(rawMistakes);
  const profiles = students.map((s) => errorProfile(mistakes, s.id));
  const classProfile = errorProfile(mistakes, 'ALL');
  const totalMarksLost = classProfile.totalMarksLost;
  const studentCount = students.length;
  const divisor = Math.max(1, studentCount);
  const auditLog = buildAuditLog(
    { totalMistakes: mistakes.length, studentCount },
    profiles.map((p) => ({
      studentId: p.studentId,
      name: students.find((s) => s.id === p.studentId)?.name ?? p.studentId,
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
      totalStudents: studentCount,
      totalMistakes: mistakes.length,
      totalMarksLost,
      avgMarksLostPerStudent: Math.round((totalMarksLost / divisor) * 10) / 10,
      avgMistakesPerStudent: Math.round((mistakes.length / divisor) * 10) / 10,
      topErrorType: classProfile.topType,
      topErrorTypeMarksLost: classProfile.topTypeMarksLost,
      topTopic: classProfile.byTopic[0]?.topic ?? '—',
      topTopicMarksLost: classProfile.byTopic[0]?.marksLost ?? 0,
      repeatTopicCount: classProfile.repeatTopics.length
    },
    byTypeTotals
  };
}

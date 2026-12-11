/**
 * @file Compare: one student against the class average, per error type and
 * per subject. Rank 1 = fewest marks lost (best). All figures recompute
 * from the classified log.
 */
import { STUDENTS } from '../data/index.js';
import { errorProfile } from './profile.js';

/**
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {string} studentId
 * @param {{ id: string, name: string }[]} [students] roster to compare
 *   against — defaults to the seeded STUDENTS, so existing callers (and
 *   the demo) are unchanged. Connected mode passes the roster loaded
 *   from Supabase.
 */
export function compareStudent(mistakes, studentId, students = STUDENTS) {
  const profiles = students.map((s) => errorProfile(mistakes, s.id));
  const mine = profiles.find((p) => p.studentId === studentId) ?? errorProfile(mistakes, studentId);
  const divisor = Math.max(1, profiles.length);
  const classAvgMistakes =
    Math.round((profiles.reduce((s, p) => s + p.totalMistakes, 0) / divisor) * 10) / 10;
  const classAvgMarksLost =
    Math.round((profiles.reduce((s, p) => s + p.totalMarksLost, 0) / divisor) * 10) / 10;
  const betterThan = profiles.filter((p) => p.totalMarksLost < mine.totalMarksLost).length;
  const rank = betterThan + 1;
  const byType = Object.keys(mine.byType).map((t) => {
    const row = mine.byType[t] ?? { count: 0, marksLost: 0, sharePct: 0 };
    const classCountAvg =
      Math.round((profiles.reduce((s, p) => s + (p.byType[t]?.count ?? 0), 0) / divisor) * 10) / 10;
    const classMarksAvg =
      Math.round((profiles.reduce((s, p) => s + (p.byType[t]?.marksLost ?? 0), 0) / divisor) * 10) /
      10;
    return {
      type: t,
      student: row.count,
      studentMarksLost: row.marksLost,
      classAvg: classCountAvg,
      classAvgMarksLost: classMarksAvg
    };
  });
  const bySubject = mine.bySubject.map((row) => {
    const classAvgForSubject =
      Math.round(
        (profiles.reduce((s, p) => {
          const hit = p.bySubject.find((b) => b.subject === row.subject);
          return s + (hit ? hit.marksLost : 0);
        }, 0) /
          divisor) *
          10
      ) / 10;
    return {
      subject: row.subject,
      studentMarksLost: row.marksLost,
      classAvgMarksLost: classAvgForSubject
    };
  });
  return {
    studentId,
    totalMistakes: mine.totalMistakes,
    totalMarksLost: mine.totalMarksLost,
    classAvgMistakes,
    classAvgMarksLost,
    rank,
    totalStudents: profiles.length,
    betterThan,
    byType,
    bySubject
  };
}

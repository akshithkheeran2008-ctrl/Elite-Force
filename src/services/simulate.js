/**
 * @file Simulation: "what if I fix my top error type?" — a what-if model,
 * not a prediction. Fixing an error type recovers FIX_RATE (70%) of the
 * marks it cost, because a fix never recovers everything. Scores are
 * computed against the 5-test total (5 x 240 = 1200 marks).
 */
import { FIX_RATE } from './fixPlan.js';
import { errorProfile } from './profile.js';

export const TOTAL_POSSIBLE_MARKS = 1200;

/**
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {string} studentId
 * @param {string} errorType
 * @param {number} [fixRate]
 */
export function simulateFix(mistakes, studentId, errorType, fixRate = FIX_RATE) {
  // Clamp to a real share: >1 would project a score above the maximum,
  // <0 would worsen it, and a non-finite rate falls back to the default.
  const rate = Number.isFinite(fixRate) ? Math.min(1, Math.max(0, fixRate)) : FIX_RATE;
  const profile = errorProfile(mistakes, studentId);
  const typeRow = profile.byType[errorType] ?? { count: 0, marksLost: 0 };
  const recoverable = Math.round(typeRow.marksLost * rate * 10) / 10;
  const currentScore = TOTAL_POSSIBLE_MARKS - profile.totalMarksLost;
  return {
    studentId,
    errorType,
    fixRate: rate,
    mistakesOfType: typeRow.count,
    marksLostOfType: typeRow.marksLost,
    currentMarksLost: profile.totalMarksLost,
    currentScore,
    recoverable,
    projectedMarksLost: Math.round((profile.totalMarksLost - recoverable) * 10) / 10,
    projectedScore: Math.round((currentScore + recoverable) * 10) / 10,
    projectedScorePct:
      Math.round(((currentScore + recoverable) / TOTAL_POSSIBLE_MARKS) * 1000) / 10,
    currentScorePct: Math.round((currentScore / TOTAL_POSSIBLE_MARKS) * 1000) / 10,
    perTest: profile.perTest.map((t) => ({
      testId: t.testId,
      marksLost: t.marksLost,
      // Recovery is spread pro-rata across tests by that test's share of
      // the student's total marks lost.
      projectedMarksLost:
        profile.totalMarksLost === 0
          ? 0
          : Math.round((t.marksLost - (recoverable * t.marksLost) / profile.totalMarksLost) * 10) /
            10
    }))
  };
}

/**
 * Simulate fixing EVERY error type at the same rate, for the class table.
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {string} studentId
 * @param {number} [fixRate]
 */
export function simulateAllTypes(mistakes, studentId, fixRate = FIX_RATE) {
  return Object.keys(errorProfile(mistakes, studentId).byType).map((t) =>
    simulateFix(mistakes, studentId, t, fixRate)
  );
}

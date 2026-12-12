/**
 * @file projectNextTest: the deterministic next-test projection.
 * Fixtures are marks-lost-per-test series with hand-computed
 * least-squares expectations — exact values, not snapshots of
 * whatever the code happens to return.
 */
import { describe, expect, it } from 'vitest';
import { projectNextTest } from '../src/services/trends.js';

/** @param {Object} [overrides] */
function mistake(overrides = {}) {
  return {
    id: 'M-001',
    studentId: 'S01',
    subject: 'Mathematics',
    testId: 'T1',
    date: '2026-09-07',
    topic: 'Algebra',
    question: 'Q1',
    marksLost: 2,
    timeTakenSec: 120,
    timeAllocatedSec: 180,
    rushed: false,
    misread: false,
    knewConcept: true,
    slip: true,
    detail: '',
    type: 'conceptual',
    ...overrides
  };
}

/**
 * One mistake per test carrying that test's total marks lost.
 * @param {number[]} marksPerTest
 * @param {Object} [overrides] applied to every mistake
 */
function logFromMarks(marksPerTest, overrides = {}) {
  return marksPerTest.map((marksLost, i) =>
    mistake({ id: `M-${i + 1}`, testId: `T${i + 1}`, marksLost, ...overrides })
  );
}

const TESTS4 = ['T1', 'T2', 'T3', 'T4'];

describe('projectNextTest exact projections', () => {
  it('projects a steady improvement: 12, 10, 8, 6 -> 4 next test', () => {
    const out = projectNextTest(logFromMarks([12, 10, 8, 6]), TESTS4);
    expect(out.sufficient).toBe(true);
    expect(out.reason).toBeNull();
    expect(out.testsUsed).toBe(4);
    expect(out.perTest).toEqual([
      { testId: 'T1', count: 1, marksLost: 12 },
      { testId: 'T2', count: 1, marksLost: 10 },
      { testId: 'T3', count: 1, marksLost: 8 },
      { testId: 'T4', count: 1, marksLost: 6 }
    ]);
    // Line is exactly 12 - 2x, so x=4 gives 4 with zero scatter.
    expect(out.projectedMarksLost).toBe(4);
    expect(out.rangeLow).toBe(4);
    expect(out.rangeHigh).toBe(4);
    expect(out.residualStdDev).toBe(0);
    expect(out.slopeMarksLostPerTest).toBe(-2);
    expect(out.improvementRatePerTest).toBe(2);
    expect(out.direction).toBe('improving');
    expect(out.lastTestMarksLost).toBe(6);
    expect(out.averageMarksLostPerTest).toBe(9);
  });

  it('widens the range by the residual scatter: 10, 6, 8 -> 6 (3.6-8.4)', () => {
    const out = projectNextTest(logFromMarks([10, 6, 8]), ['T1', 'T2', 'T3']);
    // Least squares: slope -1, intercept 9, projection at x=3 is 6.
    // Residuals 1, -2, 1 -> sd sqrt(6/1) = 2.449 -> range 6 +/- 2.4.
    expect(out.projectedMarksLost).toBe(6);
    expect(out.residualStdDev).toBe(2.4);
    expect(out.rangeLow).toBe(3.6);
    expect(out.rangeHigh).toBe(8.4);
    expect(out.rangeLow).toBeLessThan(out.projectedMarksLost);
    expect(out.projectedMarksLost).toBeLessThan(out.rangeHigh);
    expect(out.improvementRatePerTest).toBe(1);
    expect(out.averageMarksLostPerTest).toBe(8);
  });

  it('projects a worsening trend and a flat trend honestly', () => {
    const worsening = projectNextTest(logFromMarks([2, 4, 6, 8]), TESTS4);
    expect(worsening.projectedMarksLost).toBe(10);
    expect(worsening.improvementRatePerTest).toBe(-2);
    expect(worsening.direction).toBe('worsening');

    const flat = projectNextTest(logFromMarks([5, 5, 5]), ['T1', 'T2', 'T3']);
    expect(flat.projectedMarksLost).toBe(5);
    expect(flat.improvementRatePerTest).toBe(0);
    expect(flat.direction).toBe('flat');
  });

  it('floors the projection at 0 instead of projecting negative marks', () => {
    // 9 -> 3 is slope -6; the raw line at x=2 is -3.
    const out = projectNextTest(logFromMarks([9, 3]), ['T1', 'T2']);
    expect(out.projectedMarksLost).toBe(0);
    expect(out.rangeLow).toBe(0);
    expect(out.rangeHigh).toBe(0);
  });

  it('caps a single student at the latest test maximum marks', () => {
    const tests = [
      { id: 'T1', totalMarks: 240 },
      { id: 'T2', totalMarks: 240 }
    ];
    // 210 -> 230 is slope +20; raw projection 250 exceeds the 240 max.
    const scoped = projectNextTest(logFromMarks([210, 230]), tests, 'S01');
    expect(scoped.projectedMarksLost).toBe(240);
    expect(scoped.rangeHigh).toBe(240);
    // The whole-class total is NOT capped: a class can lose more
    // marks in total than one test is worth.
    const wholeClass = projectNextTest(logFromMarks([210, 230]), tests);
    expect(wholeClass.projectedMarksLost).toBe(250);
  });

  it('scopes to one student when a studentId is given', () => {
    const log = [
      ...logFromMarks([12, 10, 8, 6]),
      ...logFromMarks([20, 20, 20, 20], { studentId: 'S02' }).map((m, i) => ({
        ...m,
        id: `X-${i + 1}`
      }))
    ];
    const scoped = projectNextTest(log, TESTS4, 'S01');
    expect(scoped.studentId).toBe('S01');
    expect(scoped.projectedMarksLost).toBe(4);
    const wholeClass = projectNextTest(log, TESTS4);
    expect(wholeClass.studentId).toBeNull();
    expect(wholeClass.projectedMarksLost).toBe(24);
  });

  it('ranks the topics driving the projected level by marks lost', () => {
    const log = [
      mistake({ id: 'A1', testId: 'T1', topic: 'Algebra', marksLost: 6 }),
      mistake({ id: 'G1', testId: 'T1', topic: 'Geometry', marksLost: 2 }),
      mistake({ id: 'A2', testId: 'T2', topic: 'Algebra', marksLost: 4 }),
      mistake({ id: 'G2', testId: 'T2', topic: 'Geometry', marksLost: 2 }),
      mistake({ id: 'A3', testId: 'T3', topic: 'Algebra', marksLost: 2 })
    ];
    const out = projectNextTest(log, ['T1', 'T2', 'T3']);
    expect(out.topTopics).toEqual([
      { subject: 'Mathematics', topic: 'Algebra', count: 3, marksLost: 12, sharePct: 75 },
      { subject: 'Mathematics', topic: 'Geometry', count: 2, marksLost: 4, sharePct: 25 }
    ]);
  });

  it('is deterministic and always carries its assumptions', () => {
    const log = logFromMarks([10, 6, 8]);
    const first = projectNextTest(log, ['T1', 'T2', 'T3']);
    const second = projectNextTest(log, ['T1', 'T2', 'T3']);
    expect(second).toEqual(first);
    expect(first.assumptions.length).toBeGreaterThan(0);
    expect(first.assumptions[0]).toMatch(/Estimate only/);
    expect(first.assumptions.join(' ')).toMatch(/similar in difficulty and maximum marks/);
  });
});

describe('projectNextTest insufficient data', () => {
  it('refuses to project from fewer than 2 tests', () => {
    const one = projectNextTest(logFromMarks([7]), ['T1']);
    expect(one.sufficient).toBe(false);
    expect(one.projectedMarksLost).toBeNull();
    expect(one.rangeLow).toBeNull();
    expect(one.rangeHigh).toBeNull();
    expect(one.reason).toMatch(/at least 2 tests/);

    const none = projectNextTest([], []);
    expect(none.sufficient).toBe(false);
    expect(none.projectedMarksLost).toBeNull();
    expect(none.lastTestMarksLost).toBeNull();
  });

  it('refuses to project when no mistakes are recorded at all', () => {
    const out = projectNextTest([], ['T1', 'T2', 'T3']);
    expect(out.sufficient).toBe(false);
    expect(out.projectedMarksLost).toBeNull();
    expect(out.reason).toMatch(/No mistakes recorded/);
    expect(out.perTest).toEqual([
      { testId: 'T1', count: 0, marksLost: 0 },
      { testId: 'T2', count: 0, marksLost: 0 },
      { testId: 'T3', count: 0, marksLost: 0 }
    ]);
  });

  it('refuses to project when mistakes exist in only one test', () => {
    const out = projectNextTest(logFromMarks([8]), ['T1', 'T2', 'T3']);
    expect(out.sufficient).toBe(false);
    expect(out.projectedMarksLost).toBeNull();
    expect(out.reason).toMatch(/only 1 test/);
  });

  it('still states assumptions when data is insufficient', () => {
    const out = projectNextTest([], ['T1']);
    expect(out.assumptions[0]).toMatch(/Estimate only/);
  });
});

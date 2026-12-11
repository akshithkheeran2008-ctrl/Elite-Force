import { describe, expect, it } from 'vitest';
import {
  comparePeriods,
  improvementByStudent,
  improvementByTest,
  subjectTrends,
  testHalves
} from '../src/services/trends.js';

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
    type: 'careless',
    ...overrides
  };
}

const LOG = [
  mistake({
    id: 'M-1',
    studentId: 'S01',
    subject: 'Mathematics',
    testId: 'T1',
    marksLost: 3,
    type: 'conceptual'
  }),
  mistake({
    id: 'M-2',
    studentId: 'S01',
    subject: 'Mathematics',
    testId: 'T1',
    marksLost: 2,
    type: 'careless'
  }),
  mistake({
    id: 'M-3',
    studentId: 'S01',
    subject: 'Mathematics',
    testId: 'T2',
    marksLost: 4,
    type: 'conceptual'
  }),
  mistake({
    id: 'M-4',
    studentId: 'S02',
    subject: 'Physics',
    testId: 'T1',
    marksLost: 1,
    type: 'careless'
  }),
  mistake({
    id: 'M-5',
    studentId: 'S02',
    subject: 'Physics',
    testId: 'T2',
    marksLost: 5,
    type: 'time-pressure'
  }),
  mistake({
    id: 'M-6',
    studentId: 'S02',
    subject: 'Physics',
    testId: 'T2',
    marksLost: 1,
    type: 'careless'
  })
];

describe('subjectTrends', () => {
  it('groups mistakes and marks lost per subject per test', () => {
    const rows = subjectTrends(LOG, ['T1', 'T2']);
    expect(rows).toHaveLength(2);
    // Mathematics is costliest (9 marks) so it ranks first.
    expect(rows[0].subject).toBe('Mathematics');
    expect(rows[0].totalCount).toBe(3);
    expect(rows[0].totalMarksLost).toBe(9);
    expect(rows[0].perTest).toEqual([
      { testId: 'T1', count: 2, marksLost: 5 },
      { testId: 'T2', count: 1, marksLost: 4 }
    ]);
    expect(rows[1].subject).toBe('Physics');
    expect(rows[1].perTest).toEqual([
      { testId: 'T1', count: 1, marksLost: 1 },
      { testId: 'T2', count: 2, marksLost: 6 }
    ]);
  });

  it('keeps zero cells for tests with no mistakes in a subject', () => {
    const rows = subjectTrends(LOG, ['T1', 'T2', 'T3']);
    expect(rows[0].perTest[2]).toEqual({ testId: 'T3', count: 0, marksLost: 0 });
  });

  it('accepts test objects as well as plain ids, and defaults to the log order', () => {
    expect(subjectTrends(LOG, [{ id: 'T1' }, { id: 'T2' }])).toEqual(
      subjectTrends(LOG, ['T1', 'T2'])
    );
    expect(subjectTrends(LOG).map((r) => r.subject)).toEqual(['Mathematics', 'Physics']);
  });

  it('returns an empty list for an empty log', () => {
    expect(subjectTrends([], ['T1', 'T2'])).toEqual([]);
    expect(subjectTrends([])).toEqual([]);
  });
});

describe('improvementByTest', () => {
  it('totals each test and deltas vs the previous test', () => {
    const rows = improvementByTest(LOG, ['T1', 'T2']);
    expect(rows).toEqual([
      { testId: 'T1', count: 3, marksLost: 6, deltaCount: null, deltaMarksLost: null },
      { testId: 'T2', count: 3, marksLost: 10, deltaCount: 0, deltaMarksLost: 4 }
    ]);
  });

  it('gives the first test null deltas — no invented baseline', () => {
    const rows = improvementByTest([mistake()], ['T1']);
    expect(rows[0].deltaCount).toBeNull();
    expect(rows[0].deltaMarksLost).toBeNull();
  });

  it('returns zero rows for an empty log with no test list, and zero totals otherwise', () => {
    expect(improvementByTest([])).toEqual([]);
    expect(improvementByTest([], ['T1', 'T2'])).toEqual([
      { testId: 'T1', count: 0, marksLost: 0, deltaCount: null, deltaMarksLost: null },
      { testId: 'T2', count: 0, marksLost: 0, deltaCount: 0, deltaMarksLost: 0 }
    ]);
  });
});

describe('comparePeriods', () => {
  it('compares earlier vs later totals with a signed delta', () => {
    const out = comparePeriods(LOG, ['T1'], ['T2']);
    expect(out.earlier).toEqual({
      testIds: ['T1'],
      count: 3,
      marksLost: 6,
      topType: 'conceptual',
      topTypeMarksLost: 3
    });
    expect(out.later.count).toBe(3);
    expect(out.later.marksLost).toBe(10);
    expect(out.later.topType).toBe('time-pressure');
    expect(out.deltaCount).toBe(0);
    expect(out.deltaMarksLost).toBe(4);
    expect(out.deltaMarksLostPct).toBe(66.7);
  });

  it('handles empty periods: null top type and null percentage', () => {
    const out = comparePeriods(LOG, ['T9'], ['T1']);
    expect(out.earlier).toEqual({
      testIds: ['T9'],
      count: 0,
      marksLost: 0,
      topType: null,
      topTypeMarksLost: 0
    });
    expect(out.deltaMarksLost).toBe(6);
    expect(out.deltaMarksLostPct).toBeNull();
    expect(comparePeriods([], ['T1'], ['T2']).deltaMarksLostPct).toBeNull();
  });
});

describe('testHalves', () => {
  it('splits five tests into T1–T2 vs T4–T5, middle test in neither half', () => {
    expect(testHalves(['T1', 'T2', 'T3', 'T4', 'T5'])).toEqual({
      earlier: ['T1', 'T2'],
      later: ['T4', 'T5']
    });
  });

  it('splits an even list cleanly and returns empty halves for a single test', () => {
    expect(testHalves(['T1', 'T2', 'T3', 'T4'])).toEqual({
      earlier: ['T1', 'T2'],
      later: ['T3', 'T4']
    });
    expect(testHalves(['T1'])).toEqual({ earlier: [], later: [] });
    expect(testHalves([])).toEqual({ earlier: [], later: [] });
  });
});

describe('improvementByStudent', () => {
  it('ranks most-improved first by marks-lost delta, middle test excluded', () => {
    const log = [
      // S01 improves: 5 marks in T1, 1 in T3 (T2 is the middle test, ignored).
      mistake({ id: 'A1', studentId: 'S01', testId: 'T1', marksLost: 5 }),
      mistake({ id: 'A2', studentId: 'S01', testId: 'T2', marksLost: 9 }),
      mistake({ id: 'A3', studentId: 'S01', testId: 'T3', marksLost: 1 }),
      // S02 declines: 1 mark in T1, 4 in T3.
      mistake({ id: 'B1', studentId: 'S02', testId: 'T1', marksLost: 1 }),
      mistake({ id: 'B2', studentId: 'S02', testId: 'T3', marksLost: 4 })
    ];
    const rows = improvementByStudent(log, ['T1', 'T2', 'T3']);
    expect(rows).toEqual([
      {
        studentId: 'S01',
        earlierMarksLost: 5,
        earlierCount: 1,
        laterMarksLost: 1,
        laterCount: 1,
        deltaCount: 0,
        deltaMarksLost: -4
      },
      {
        studentId: 'S02',
        earlierMarksLost: 1,
        earlierCount: 1,
        laterMarksLost: 4,
        laterCount: 1,
        deltaCount: 0,
        deltaMarksLost: 3
      }
    ]);
  });

  it('returns no rows when there is nothing to compare', () => {
    expect(improvementByStudent([], ['T1', 'T2'])).toEqual([]);
    expect(improvementByStudent(LOG, ['T1'])).toEqual([]);
  });
});

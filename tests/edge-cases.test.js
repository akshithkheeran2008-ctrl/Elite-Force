import { describe, expect, it } from 'vitest';
import { classifyAll, classifyMistake } from '../src/services/classify.js';
import { compareStudent } from '../src/services/compare.js';
import { FIX_RATE, fixPlan } from '../src/services/fixPlan.js';
import { errorProfile, filterMistakes, trendByTest } from '../src/services/profile.js';
import { simulateAllTypes, simulateFix, TOTAL_POSSIBLE_MARKS } from '../src/services/simulate.js';
import {
  comparePeriods,
  improvementByStudent,
  improvementByTest,
  subjectTrends,
  testHalves
} from '../src/services/trends.js';

/**
 * Boundary / edge cases for the pure engine services.
 *
 * engine.test.js pins the worked example on the seeded log; this file
 * pins what happens at the edges: empty logs, unknown students/types,
 * exact thresholds, ties, and zero denominators. Only behaviour that
 * is actually sane is asserted. Known questionable behaviours are
 * deliberately NOT encoded as expected (reported to the coordinator):
 *  - classifyMistake treats a negative timeTakenSec as time-pressure
 *    (and prints the negative seconds in its reason);
 *  - errorProfile counts a mistake with an unknown `type` in the
 *    totals but in no byType bucket, so shares can sum below 100;
 *  - subjectTrends with an explicit empty test list returns subject
 *    rows whose totals are 0 even though mistakes exist.
 */

function mistake(overrides = {}) {
  return {
    id: 'M-1',
    studentId: 'S01',
    subject: 'Mathematics',
    topic: 'Algebra',
    testId: 'T1',
    type: 'conceptual',
    marksLost: 3,
    ...overrides
  };
}

function classifyInput(overrides = {}) {
  return {
    misread: false,
    knewConcept: true,
    rushed: false,
    slip: true,
    timeTakenSec: 120,
    timeAllocatedSec: 180,
    detail: '',
    ...overrides
  };
}

describe('classifyMistake boundaries', () => {
  it('exactly 35% of allocated time is time-pressure; just above is not', () => {
    expect(classifyMistake(classifyInput({ timeTakenSec: 35, timeAllocatedSec: 100 })).type).toBe(
      'time-pressure'
    );
    expect(classifyMistake(classifyInput({ timeTakenSec: 36, timeAllocatedSec: 100 })).type).toBe(
      'careless'
    );
  });

  it('zero allocated time never triggers the rushed-by-clock rule', () => {
    const verdict = classifyMistake(classifyInput({ timeTakenSec: 0, timeAllocatedSec: 0 }));
    expect(verdict.type).toBe('careless');
  });

  it('priority order holds when every signal fires at once', () => {
    const all = classifyInput({ misread: true, knewConcept: false, rushed: true });
    expect(classifyMistake(all).type).toBe('misreading');
    expect(classifyMistake({ ...all, misread: false }).type).toBe('conceptual');
    expect(classifyMistake({ ...all, misread: false, knewConcept: true }).type).toBe(
      'time-pressure'
    );
  });

  it('an empty detail still yields a reason (no blank explanation)', () => {
    for (const overrides of [{ misread: true }, { knewConcept: false }, {}, { slip: false }]) {
      const verdict = classifyMistake(classifyInput(overrides));
      expect(verdict.reasons.length).toBeGreaterThan(0);
      expect(verdict.reasons.every((r) => r.trim().length > 0)).toBe(true);
    }
  });

  it('classifyAll on an empty log is empty and does not throw', () => {
    expect(classifyAll([])).toEqual([]);
  });

  it('classifyAll overwrites a stale type without mutating the input', () => {
    const input = [{ ...classifyInput(), type: 'conceptual' }];
    const out = classifyAll(input);
    expect(out[0].type).toBe('careless');
    expect(input[0].type).toBe('conceptual');
    expect(out[0]).not.toBe(input[0]);
  });
});

describe('errorProfile boundaries', () => {
  it('empty log: zeroed profile, all four type buckets present, no NaN', () => {
    const profile = errorProfile([], 'S01');
    expect(profile.totalMistakes).toBe(0);
    expect(profile.totalMarksLost).toBe(0);
    expect(profile.avgMarksLostPerMistake).toBe(0);
    expect(Object.keys(profile.byType).sort()).toEqual(
      ['careless', 'conceptual', 'misreading', 'time-pressure'].sort()
    );
    for (const row of Object.values(profile.byType)) {
      expect(row).toEqual({ count: 0, marksLost: 0, sharePct: 0 });
    }
    expect(profile.topTypeMarksLost).toBe(0);
    expect(profile.topTypeSharePct).toBe(0);
    expect(profile.bySubject).toEqual([]);
    expect(profile.byTopic).toEqual([]);
    expect(profile.repeatTopics).toEqual([]);
    expect(profile.perTest).toEqual([]);
  });

  it('unknown student on a non-empty log gets the same zeroed profile', () => {
    const profile = errorProfile([mistake(), mistake({ studentId: 'S02' })], 'S99');
    expect(profile.studentId).toBe('S99');
    expect(profile.totalMistakes).toBe(0);
    expect(profile.totalMarksLost).toBe(0);
    expect(profile.avgMarksLostPerMistake).toBe(0);
  });

  it("'ALL' aggregates every student, including non-roster ids", () => {
    const profile = errorProfile(
      [
        mistake(),
        mistake({ studentId: 'S02', marksLost: 2 }),
        mistake({ studentId: 'S99', marksLost: 5 })
      ],
      'ALL'
    );
    expect(profile.totalMistakes).toBe(3);
    expect(profile.totalMarksLost).toBe(10);
  });

  it('shares are rounded to one decimal (thirds)', () => {
    const profile = errorProfile(
      [mistake(), mistake({ type: 'careless' }), mistake({ type: 'misreading' })],
      'S01'
    );
    expect(profile.byType.conceptual.sharePct).toBe(33.3);
    expect(profile.byType.careless.sharePct).toBe(33.3);
    expect(profile.byType['time-pressure'].sharePct).toBe(0);
  });

  it('top type is decided by marks lost, not by count', () => {
    const profile = errorProfile(
      [
        mistake({ type: 'careless', marksLost: 1 }),
        mistake({ type: 'careless', marksLost: 1 }),
        mistake({ type: 'careless', marksLost: 1 }),
        mistake({ type: 'misreading', marksLost: 10 })
      ],
      'S01'
    );
    expect(profile.topType).toBe('misreading');
    expect(profile.topTypeMarksLost).toBe(10);
  });

  it('repeat topics need exactly 3 occurrences (2 is not a repeat)', () => {
    const profile = errorProfile(
      [
        mistake(),
        mistake(),
        mistake(),
        mistake({ topic: 'Geometry' }),
        mistake({ topic: 'Geometry' })
      ],
      'S01'
    );
    expect(profile.repeatTopics).toEqual([
      { topic: 'Algebra', subject: 'Mathematics', count: 3, marksLost: 9 }
    ]);
  });

  it('per-test rows are sorted by test id', () => {
    const profile = errorProfile(
      [mistake({ testId: 'T3' }), mistake({ testId: 'T1' }), mistake({ testId: 'T2' })],
      'S01'
    );
    expect(profile.perTest.map((t) => t.testId)).toEqual(['T1', 'T2', 'T3']);
  });
});

describe('filterMistakes / trendByTest boundaries', () => {
  const log = [
    mistake(),
    mistake({ studentId: 'S02', subject: 'Science', testId: 'T2', type: 'careless' })
  ];

  it('empty filters and explicit all both mean no filtering', () => {
    expect(filterMistakes(log, {})).toHaveLength(2);
    expect(
      filterMistakes(log, { studentId: 'all', subject: 'all', testId: 'all', type: 'all' })
    ).toHaveLength(2);
  });

  it('a filter value that matches nothing yields an empty list', () => {
    expect(filterMistakes(log, { studentId: 'S99' })).toEqual([]);
    expect(filterMistakes(log, { subject: 'History' })).toEqual([]);
    expect(filterMistakes([], { studentId: 'S01' })).toEqual([]);
  });

  it('trendByTest on an empty log is empty', () => {
    expect(trendByTest([])).toEqual([]);
  });
});

describe('fixPlan boundaries', () => {
  it('empty profile: no steps, nothing recoverable', () => {
    expect(fixPlan(errorProfile([], 'S01'), [])).toEqual({
      steps: [],
      totalRecoverable: 0,
      totalMarksLost: 0
    });
  });

  it('unknown student: empty plan even on a non-empty log', () => {
    const log = [mistake()];
    const plan = fixPlan(errorProfile(log, 'S99'), log);
    expect(plan.steps).toEqual([]);
    expect(plan.totalRecoverable).toBe(0);
  });

  it('caps the plan at the top 4 topics, costliest first', () => {
    const log = ['A', 'B', 'C', 'D', 'E'].map((topic, i) =>
      mistake({ topic, marksLost: 20 - i * 3 })
    );
    const plan = fixPlan(errorProfile(log, 'S01'), log);
    expect(plan.steps).toHaveLength(4);
    expect(plan.steps.map((s) => s.focus)).toEqual([
      'A (Mathematics)',
      'B (Mathematics)',
      'C (Mathematics)',
      'D (Mathematics)'
    ]);
    expect(plan.steps.map((s) => s.rank)).toEqual([1, 2, 3, 4]);
  });

  it('sessions per week step up at exactly 9 marks lost', () => {
    const at = (marksLost) =>
      fixPlan(errorProfile([mistake({ marksLost })], 'S01'), []).steps[0].sessionsPerWeek;
    expect(at(9)).toBe(3);
    expect(at(8)).toBe(2);
    expect(at(0)).toBe(2);
  });

  it('recovery is FIX_RATE of marks lost, rounded to one decimal', () => {
    expect(FIX_RATE).toBe(0.7);
    const plan = fixPlan(errorProfile([mistake({ marksLost: 3 })], 'S01'), []);
    expect(plan.steps[0].estimatedRecovery).toBe(2.1);
    expect(plan.totalRecoverable).toBe(2.1);
  });

  it('step error type is the dominant type for that topic, not the overall top', () => {
    const log = [
      mistake({ topic: 'Algebra', type: 'careless', marksLost: 10 }),
      mistake({ topic: 'Geometry', type: 'conceptual', marksLost: 30 })
    ];
    const plan = fixPlan(errorProfile(log, 'S01'), log);
    expect(plan.steps.map((s) => [s.focus, s.errorType])).toEqual([
      ['Geometry (Mathematics)', 'conceptual'],
      ['Algebra (Mathematics)', 'careless']
    ]);
  });

  it('without a log, steps fall back to the overall top type with guidance', () => {
    const log = [
      mistake({ topic: 'Algebra', type: 'careless', marksLost: 10 }),
      mistake({ topic: 'Geometry', type: 'conceptual', marksLost: 30 })
    ];
    const plan = fixPlan(errorProfile(log, 'S01'));
    expect(plan.steps.every((s) => s.errorType === 'conceptual')).toBe(true);
    expect(plan.steps.every((s) => s.action.length > 0 && s.drill.length > 0)).toBe(true);
  });
});

describe('compareStudent boundaries', () => {
  const roster = [
    { id: 'S01', name: 'A' },
    { id: 'S02', name: 'B' },
    { id: 'S03', name: 'C' }
  ];

  it('empty roster: zero averages, no NaN/Infinity anywhere', () => {
    const cmp = compareStudent([], 'S01', []);
    expect(cmp.totalStudents).toBe(0);
    expect(cmp.classAvgMistakes).toBe(0);
    expect(cmp.classAvgMarksLost).toBe(0);
    expect(cmp.byType).toHaveLength(4);
    for (const row of cmp.byType) {
      expect(Number.isFinite(row.classAvg)).toBe(true);
      expect(Number.isFinite(row.classAvgMarksLost)).toBe(true);
    }
  });

  it('unknown student on an empty log: zeroed, finite, class averages zero', () => {
    const cmp = compareStudent([], 'S99', roster);
    expect(cmp.totalMistakes).toBe(0);
    expect(cmp.totalMarksLost).toBe(0);
    expect(cmp.classAvgMarksLost).toBe(0);
    expect(cmp.totalStudents).toBe(3);
    expect(cmp.bySubject).toEqual([]);
  });

  it('tied marks lost share a rank (rank counts strictly-better students)', () => {
    const log = [
      mistake({ studentId: 'S01', marksLost: 10 }),
      mistake({ studentId: 'S02', marksLost: 10 }),
      mistake({ studentId: 'S03', marksLost: 20 })
    ];
    expect(roster.map((s) => compareStudent(log, s.id, roster).rank)).toEqual([1, 1, 3]);
    expect(compareStudent(log, 'S01', roster).classAvgMarksLost).toBe(13.3);
    expect(compareStudent(log, 'S03', roster).betterThan).toBe(2);
  });

  it('a student with no mistakes ranks first against a class that has some', () => {
    const log = [mistake({ studentId: 'S02', marksLost: 10 })];
    const cmp = compareStudent(log, 'S01', roster);
    expect(cmp.rank).toBe(1);
    expect(cmp.totalMarksLost).toBe(0);
    expect(cmp.classAvgMarksLost).toBe(3.3);
  });
});

describe('simulateFix boundaries', () => {
  const log = [mistake({ marksLost: 10 }), mistake({ type: 'careless', marksLost: 4 })];

  it('fixRate 0 recovers nothing and projects the current score', () => {
    const sim = simulateFix(log, 'S01', 'conceptual', 0);
    expect(sim.recoverable).toBe(0);
    expect(sim.projectedMarksLost).toBe(sim.currentMarksLost);
    expect(sim.projectedScore).toBe(sim.currentScore);
    expect(sim.projectedScorePct).toBe(sim.currentScorePct);
  });

  it('fixRate 1 recovers every mark of that type and no more', () => {
    const sim = simulateFix(log, 'S01', 'conceptual', 1);
    expect(sim.recoverable).toBe(10);
    expect(sim.projectedMarksLost).toBe(4);
    expect(sim.projectedScore).toBe(TOTAL_POSSIBLE_MARKS - 4);
    expect(sim.projectedScore).toBeLessThanOrEqual(TOTAL_POSSIBLE_MARKS);
  });

  it('default fix rate is FIX_RATE', () => {
    const sim = simulateFix(log, 'S01', 'conceptual');
    expect(sim.fixRate).toBe(FIX_RATE);
    expect(sim.recoverable).toBe(7);
  });

  it('out-of-range fix rates are clamped, non-finite falls back to FIX_RATE', () => {
    expect(simulateFix(log, 'S01', 'conceptual', 2).fixRate).toBe(1);
    expect(simulateFix(log, 'S01', 'conceptual', 2).projectedScore).toBeLessThanOrEqual(
      TOTAL_POSSIBLE_MARKS
    );
    expect(simulateFix(log, 'S01', 'conceptual', -1).fixRate).toBe(0);
    expect(simulateFix(log, 'S01', 'conceptual', Number.NaN).fixRate).toBe(FIX_RATE);
    expect(simulateFix(log, 'S01', 'conceptual', Number.POSITIVE_INFINITY).fixRate).toBe(
      FIX_RATE
    );
  });

  it('unknown error type recovers nothing but keeps current figures', () => {
    const sim = simulateFix(log, 'S01', 'not-a-type');
    expect(sim.mistakesOfType).toBe(0);
    expect(sim.marksLostOfType).toBe(0);
    expect(sim.recoverable).toBe(0);
    expect(sim.projectedScore).toBe(sim.currentScore);
  });

  it('unknown student: full marks, nothing to recover, no per-test rows', () => {
    const sim = simulateFix(log, 'S99', 'conceptual');
    expect(sim.currentMarksLost).toBe(0);
    expect(sim.currentScore).toBe(TOTAL_POSSIBLE_MARKS);
    expect(sim.currentScorePct).toBe(100);
    expect(sim.recoverable).toBe(0);
    expect(sim.perTest).toEqual([]);
  });

  it('empty log: simulateAllTypes covers all four types at full marks', () => {
    const sims = simulateAllTypes([], 'S01');
    expect(sims.map((s) => s.errorType).sort()).toEqual(
      ['careless', 'conceptual', 'misreading', 'time-pressure'].sort()
    );
    expect(
      sims.every((s) => s.recoverable === 0 && s.projectedScore === TOTAL_POSSIBLE_MARKS)
    ).toBe(true);
  });

  it('per-test projection is zero-safe when the student lost no marks', () => {
    const sim = simulateFix([mistake({ marksLost: 0 })], 'S01', 'conceptual');
    expect(sim.perTest).toEqual([{ testId: 'T1', marksLost: 0, projectedMarksLost: 0 }]);
    expect(Number.isFinite(sim.projectedScorePct)).toBe(true);
  });
});

describe('trends boundaries', () => {
  it('testHalves: empty and single-test lists have no halves', () => {
    expect(testHalves([])).toEqual({ earlier: [], later: [] });
    expect(testHalves(['T1'])).toEqual({ earlier: [], later: [] });
  });

  it('testHalves: the middle test of an odd list belongs to neither half', () => {
    expect(testHalves(['T1', 'T2', 'T3'])).toEqual({ earlier: ['T1'], later: ['T3'] });
    expect(testHalves(['T1', 'T2', 'T3', 'T4', 'T5'])).toEqual({
      earlier: ['T1', 'T2'],
      later: ['T4', 'T5']
    });
    expect(testHalves(['T1', 'T2'])).toEqual({ earlier: ['T1'], later: ['T2'] });
  });

  it('subjectTrends on an empty log is empty', () => {
    expect(subjectTrends([])).toEqual([]);
    expect(subjectTrends([], ['T1', 'T2'])).toEqual([]);
  });

  it('subjectTrends keeps explicit zero cells for tests with no mistakes', () => {
    const [row] = subjectTrends([mistake({ testId: 'T2' })], ['T1', 'T2', 'T3']);
    expect(row.perTest).toEqual([
      { testId: 'T1', count: 0, marksLost: 0 },
      { testId: 'T2', count: 1, marksLost: 3 },
      { testId: 'T3', count: 0, marksLost: 0 }
    ]);
    expect(row.totalCount).toBe(1);
    expect(row.totalMarksLost).toBe(3);
  });

  it('improvementByTest: first test has null deltas, empty log is empty', () => {
    expect(improvementByTest([])).toEqual([]);
    expect(improvementByTest([mistake()])).toEqual([
      { testId: 'T1', count: 1, marksLost: 3, deltaCount: null, deltaMarksLost: null }
    ]);
  });

  it('improvementByTest orders test ids numerically (T2 before T10)', () => {
    const rows = improvementByTest([
      mistake({ testId: 'T10' }),
      mistake({ testId: 'T2' }),
      mistake({ testId: 'T1' })
    ]);
    expect(rows.map((r) => r.testId)).toEqual(['T1', 'T2', 'T10']);
  });

  it('improvementByTest counts an explicit test with no mistakes as zero', () => {
    const rows = improvementByTest(
      [mistake({ testId: 'T1', marksLost: 5 }), mistake({ testId: 'T3', marksLost: 2 })],
      ['T1', 'T2', 'T3']
    );
    expect(rows[1]).toEqual({
      testId: 'T2',
      count: 0,
      marksLost: 0,
      deltaCount: -1,
      deltaMarksLost: -5
    });
    expect(rows[2].deltaMarksLost).toBe(2);
  });

  it('comparePeriods: percentage is null when the earlier period lost no marks', () => {
    const cmp = comparePeriods([mistake()], [], ['T1']);
    expect(cmp.earlier.topType).toBeNull();
    expect(cmp.deltaMarksLost).toBe(3);
    expect(cmp.deltaMarksLostPct).toBeNull();
  });

  it('comparePeriods: both periods empty is a zero comparison, not NaN', () => {
    const cmp = comparePeriods([], [], []);
    expect(cmp.deltaCount).toBe(0);
    expect(cmp.deltaMarksLost).toBe(0);
    expect(cmp.deltaMarksLostPct).toBeNull();
    expect(cmp.later.topType).toBeNull();
  });

  it('comparePeriods: identical periods have zero deltas and 0%', () => {
    const cmp = comparePeriods([mistake({ marksLost: 4 })], ['T1'], ['T1']);
    expect(cmp.deltaMarksLost).toBe(0);
    expect(cmp.deltaMarksLostPct).toBe(0);
  });

  it('improvementByStudent: fewer than two tests yields no rows', () => {
    expect(improvementByStudent([])).toEqual([]);
    expect(improvementByStudent([mistake()])).toEqual([]);
  });

  it('improvementByStudent: middle test is excluded from both halves', () => {
    const rows = improvementByStudent([
      mistake({ testId: 'T1', marksLost: 5 }),
      mistake({ testId: 'T2', marksLost: 100 }),
      mistake({ testId: 'T3', marksLost: 2 })
    ]);
    expect(rows).toEqual([
      {
        studentId: 'S01',
        earlierMarksLost: 5,
        earlierCount: 1,
        laterMarksLost: 2,
        laterCount: 1,
        deltaCount: 0,
        deltaMarksLost: -3
      }
    ]);
  });

  it('improvementByStudent: a student only in the middle test is omitted', () => {
    const rows = improvementByStudent([
      mistake({ studentId: 'S01', testId: 'T1', marksLost: 5 }),
      mistake({ studentId: 'S02', testId: 'T2', marksLost: 9 }),
      mistake({ studentId: 'S01', testId: 'T3', marksLost: 2 })
    ]);
    expect(rows.map((r) => r.studentId)).toEqual(['S01']);
  });
});

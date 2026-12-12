/**
 * @file Performance trends over the recorded mistake log.
 * Every function here is pure. The trend functions return counts or sums
 * over the log (or deltas between two such sums) — measured, never
 * estimated. The one exception is projectNextTest: a deterministic
 * linear projection of marks lost, always labelled an estimate and
 * returned together with the assumptions it rests on, in the same
 * spirit as the simulate.js what-if labelling. A delta is always
 * later − earlier, so a negative marks-lost delta means fewer marks lost
 * (an improvement); the UI says so wherever a delta is shown.
 */

/**
 * @typedef {Object} TestCell
 * @property {string} testId
 * @property {number} count mistakes in this test
 * @property {number} marksLost marks lost in this test
 */

/**
 * @typedef {Object} SubjectTrend
 * @property {string} subject
 * @property {number} totalCount
 * @property {number} totalMarksLost
 * @property {TestCell[]} perTest one cell per test, in the given test order
 */

/**
 * @typedef {Object} TestImprovement
 * @property {string} testId
 * @property {number} count
 * @property {number} marksLost
 * @property {number | null} deltaCount change vs the previous test (null for the first)
 * @property {number | null} deltaMarksLost change vs the previous test (null for the first)
 */

/**
 * @typedef {Object} PeriodTotals
 * @property {string[]} testIds
 * @property {number} count
 * @property {number} marksLost
 * @property {string | null} topType error type that cost the most marks, null when empty
 * @property {number} topTypeMarksLost
 */

/**
 * @typedef {Object} PeriodComparison
 * @property {PeriodTotals} earlier
 * @property {PeriodTotals} later
 * @property {number} deltaCount later − earlier
 * @property {number} deltaMarksLost later − earlier (negative = fewer marks lost)
 * @property {number | null} deltaMarksLostPct delta as % of the earlier marks lost (null when earlier is 0)
 */

/**
 * @typedef {Object} StudentImprovement
 * @property {string} studentId
 * @property {number} earlierMarksLost
 * @property {number} earlierCount
 * @property {number} laterMarksLost
 * @property {number} laterCount
 * @property {number} deltaCount later − earlier
 * @property {number} deltaMarksLost later − earlier (negative = fewer marks lost)
 */

/**
 * Normalise the test order: an explicit list (test objects or plain ids),
 * or — when none is given — the distinct test ids in the log, sorted
 * numerically (T1, T2, … T10) so the order is chronological, not lexical.
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {(string | { id: string })[] | undefined} tests
 * @returns {string[]}
 */
function orderedTestIds(mistakes, tests) {
  if (tests !== undefined) {
    return tests.map((t) => (typeof t === 'string' ? t : t.id));
  }
  const seen = new Set();
  for (const m of mistakes ?? []) seen.add(m.testId);
  return [...seen].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * Split an ordered test list into a first half and a second half. With an
 * odd number of tests the middle test belongs to neither half, so the two
 * halves never overlap and never share a test.
 * @param {string[]} testIds ordered test ids
 * @returns {{ earlier: string[], later: string[] }}
 */
export function testHalves(testIds) {
  const half = Math.floor(testIds.length / 2);
  return {
    earlier: testIds.slice(0, half),
    later: half === 0 ? [] : testIds.slice(testIds.length - half)
  };
}

/**
 * Per-subject breakdown over tests: for each subject, mistakes and marks
 * lost in each test. Subjects are ranked by total marks lost (costliest
 * first). A subject/test cell with no mistakes is { count: 0, marksLost: 0 },
 * never omitted, so a missing bar always means "no recorded mistakes".
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {(string | { id: string })[] | undefined} [tests] test order; defaults to the tests in the log
 * @returns {SubjectTrend[]}
 */
export function subjectTrends(mistakes, tests) {
  const ids = orderedTestIds(mistakes, tests);
  /** @type {Map<string, SubjectTrend>} */
  const bySubject = new Map();
  for (const m of mistakes ?? []) {
    let row = bySubject.get(m.subject);
    if (!row) {
      row = {
        subject: m.subject,
        totalCount: 0,
        totalMarksLost: 0,
        perTest: ids.map((testId) => ({ testId, count: 0, marksLost: 0 }))
      };
      bySubject.set(m.subject, row);
    }
    const cell = row.perTest.find((p) => p.testId === m.testId);
    if (!cell) continue;
    cell.count += 1;
    cell.marksLost += m.marksLost;
    row.totalCount += 1;
    row.totalMarksLost += m.marksLost;
  }
  return [...bySubject.values()].sort(
    (a, b) => b.totalMarksLost - a.totalMarksLost || a.subject.localeCompare(b.subject)
  );
}

/**
 * Per-test totals with the change vs the previous test. The first test has
 * null deltas — there is no earlier test to compare it with, and inventing
 * one would be a fake baseline.
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {(string | { id: string })[] | undefined} [tests] test order; defaults to the tests in the log
 * @returns {TestImprovement[]}
 */
export function improvementByTest(mistakes, tests) {
  const ids = orderedTestIds(mistakes, tests);
  /** @type {Map<string, { count: number, marksLost: number }>} */
  const totals = new Map(ids.map((id) => [id, { count: 0, marksLost: 0 }]));
  for (const m of mistakes ?? []) {
    const row = totals.get(m.testId);
    if (!row) continue;
    row.count += 1;
    row.marksLost += m.marksLost;
  }
  return ids.map((testId, i) => {
    const row = totals.get(testId) ?? { count: 0, marksLost: 0 };
    const prevId = i === 0 ? undefined : ids[i - 1];
    const prev = prevId === undefined ? undefined : totals.get(prevId);
    return {
      testId,
      count: row.count,
      marksLost: row.marksLost,
      deltaCount: prev === undefined ? null : row.count - prev.count,
      deltaMarksLost: prev === undefined ? null : row.marksLost - prev.marksLost
    };
  });
}

/**
 * Totals for one set of tests: counts, marks lost, and the error type that
 * cost the most marks in that period (null when the period is empty).
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {string[]} testIds
 * @returns {PeriodTotals}
 */
function periodTotals(mistakes, testIds) {
  const wanted = new Set(testIds);
  let count = 0;
  let marksLost = 0;
  /** @type {Map<string, number>} */
  const byType = new Map();
  for (const m of mistakes ?? []) {
    if (!wanted.has(m.testId)) continue;
    count += 1;
    marksLost += m.marksLost;
    byType.set(m.type, (byType.get(m.type) ?? 0) + m.marksLost);
  }
  /** @type {string | null} */
  let topType = null;
  let topTypeMarksLost = 0;
  for (const [type, marks] of byType) {
    if (marks > topTypeMarksLost) {
      topType = type;
      topTypeMarksLost = marks;
    }
  }
  return { testIds: [...testIds], count, marksLost, topType, topTypeMarksLost };
}

/**
 * Compare two periods of tests (for example the previous test vs the latest
 * test, or the first half vs the second half). Deltas are later − earlier.
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {string[]} earlierTestIds
 * @param {string[]} laterTestIds
 * @returns {PeriodComparison}
 */
export function comparePeriods(mistakes, earlierTestIds, laterTestIds) {
  const earlier = periodTotals(mistakes, earlierTestIds);
  const later = periodTotals(mistakes, laterTestIds);
  const deltaMarksLost = later.marksLost - earlier.marksLost;
  return {
    earlier,
    later,
    deltaCount: later.count - earlier.count,
    deltaMarksLost,
    deltaMarksLostPct:
      earlier.marksLost === 0 ? null : Math.round((deltaMarksLost / earlier.marksLost) * 1000) / 10
  };
}

/**
 * Per-student improvement between the first half and the second half of the
 * tests (see testHalves: the middle test, if any, is in neither half).
 * Sorted most-improved first — that is, by marks-lost delta ascending, so
 * the students who lost the fewest extra marks (or the most fewer marks)
 * come first. Students with no recorded mistakes in either half are left
 * out: a zero-vs-zero row would look like an improvement claim about
 * nothing.
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {(string | { id: string })[] | undefined} [tests] test order; defaults to the tests in the log
 * @returns {StudentImprovement[]}
 */
export function improvementByStudent(mistakes, tests) {
  const ids = orderedTestIds(mistakes, tests);
  const { earlier, later } = testHalves(ids);
  if (earlier.length === 0 || later.length === 0) return [];
  const earlierSet = new Set(earlier);
  const laterSet = new Set(later);
  /** @type {Map<string, { earlierCount: number, earlierMarksLost: number, laterCount: number, laterMarksLost: number }>} */
  const byStudent = new Map();
  for (const m of mistakes ?? []) {
    let row = byStudent.get(m.studentId);
    if (!row) {
      row = { earlierCount: 0, earlierMarksLost: 0, laterCount: 0, laterMarksLost: 0 };
      byStudent.set(m.studentId, row);
    }
    if (earlierSet.has(m.testId)) {
      row.earlierCount += 1;
      row.earlierMarksLost += m.marksLost;
    } else if (laterSet.has(m.testId)) {
      row.laterCount += 1;
      row.laterMarksLost += m.marksLost;
    }
  }
  return [...byStudent.entries()]
    .filter(([, r]) => r.earlierCount + r.laterCount > 0)
    .map(([studentId, r]) => ({
      studentId,
      earlierMarksLost: r.earlierMarksLost,
      earlierCount: r.earlierCount,
      laterMarksLost: r.laterMarksLost,
      laterCount: r.laterCount,
      deltaCount: r.laterCount - r.earlierCount,
      deltaMarksLost: r.laterMarksLost - r.earlierMarksLost
    }))
    .sort((a, b) => a.deltaMarksLost - b.deltaMarksLost || a.studentId.localeCompare(b.studentId));
}

/**
 * @typedef {Object} ProjectionTopic
 * @property {string} subject
 * @property {string} topic
 * @property {number} count mistakes in this topic over the tests used
 * @property {number} marksLost marks lost to this topic over the tests used
 * @property {number} sharePct share of all marks lost over the tests used
 */

/**
 * @typedef {Object} NextTestProjection
 * @property {boolean} sufficient false when there is not enough recorded
 *   history to project from; the estimate fields are then null and
 *   `reason` says why — no number is invented to fill the gap
 * @property {string | null} reason why the projection is unavailable
 * @property {string | null} studentId the scoped student, null for the whole log
 * @property {number} testsUsed tests in the ordered history
 * @property {TestCell[]} perTest marks lost per test, in test order
 * @property {number | null} projectedMarksLost estimate for the next test
 * @property {number | null} rangeLow projected − 1 residual standard deviation (floored at 0)
 * @property {number | null} rangeHigh projected + 1 residual standard deviation
 * @property {number | null} residualStdDev scatter of past tests around the fitted line
 * @property {number | null} slopeMarksLostPerTest fitted change in marks lost per test
 *   (negative = fewer marks lost each test)
 * @property {number | null} improvementRatePerTest −slope: marks regained per test
 *   when positive, extra marks lost per test when negative
 * @property {'improving' | 'worsening' | 'flat' | null} direction
 * @property {number | null} lastTestMarksLost measured marks lost in the latest test
 * @property {number | null} averageMarksLostPerTest measured mean over the tests used
 * @property {ProjectionTopic[]} topTopics topics costing the most marks over
 *   the tests used — the topics driving the projected level
 * @property {string[]} assumptions stated wherever the estimate is shown
 */

/** Round to 1 decimal, the precision the rest of the app reports. @param {number} n */
function round1(n) {
  return Math.round(n * 10) / 10 + 0; // + 0 normalises -0
}

/** Round to 2 decimals (slopes are small per-test changes). @param {number} n */
function round2(n) {
  return Math.round(n * 100) / 100 + 0; // + 0 normalises -0
}

const PROJECTION_ASSUMPTIONS = [
  'Estimate only: a straight-line (least-squares) trend of marks lost per test, continued one test ahead — not a measured score and not a guarantee.',
  'Assumes the next test is similar in difficulty and maximum marks to the tests used, and that the recent rate of change continues.',
  'Based only on recorded mistakes; a test with no logged mistakes counts as 0 marks lost, so unlogged mistakes make the estimate too low.',
  'The range is the projection ± 1 residual standard deviation (how far past tests scattered around the trend line); with only 2 tests the line fits exactly and the range collapses to the projection.'
];

/**
 * Least-squares line y = intercept + slope·x over test positions,
 * with the residual standard deviation (n − 2 degrees of freedom;
 * with exactly 2 tests the fit is exact and the scatter is 0, as
 * stated in the assumptions).
 * @param {TestCell[]} perTest
 * @param {number} totalMarksLost
 */
function fitTrendLine(perTest, totalMarksLost) {
  const n = perTest.length;
  const meanX = (n - 1) / 2;
  const meanY = totalMarksLost / n;
  let sxy = 0;
  let sxx = 0;
  perTest.forEach((t, x) => {
    sxy += (x - meanX) * (t.marksLost - meanY);
    sxx += (x - meanX) ** 2;
  });
  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const residualSumSq = perTest.reduce(
    (sum, t, x) => sum + (t.marksLost - (intercept + slope * x)) ** 2,
    0
  );
  return {
    slope,
    intercept,
    meanY,
    residualStdDev: n > 2 ? Math.sqrt(residualSumSq / (n - 2)) : 0
  };
}

/**
 * Topics driving the projected level: costliest topics over the
 * tests used, ties broken alphabetically so the order is stable.
 * @param {import('./profile.js').ClassifiedMistake[]} scoped
 * @param {string[]} ids
 * @param {number} totalMarksLost
 * @returns {ProjectionTopic[]}
 */
function projectionTopTopics(scoped, ids, totalMarksLost) {
  const wanted = new Set(ids);
  /** @type {Map<string, ProjectionTopic>} */
  const byTopic = new Map();
  for (const m of scoped) {
    if (!wanted.has(m.testId)) continue;
    const key = `${m.subject}|${m.topic}`;
    let row = byTopic.get(key);
    if (!row) {
      row = { subject: m.subject, topic: m.topic, count: 0, marksLost: 0, sharePct: 0 };
      byTopic.set(key, row);
    }
    row.count += 1;
    row.marksLost += m.marksLost;
  }
  return [...byTopic.values()]
    .map((row) => ({ ...row, sharePct: round1((row.marksLost / totalMarksLost) * 100) }))
    .sort(
      (a, b) =>
        b.marksLost - a.marksLost ||
        a.topic.localeCompare(b.topic) ||
        a.subject.localeCompare(b.subject)
    )
    .slice(0, 3);
}

/**
 * Why a projection cannot be made, or null when it can. A single
 * point has no trend, and zero-mistake tests may simply be unlogged
 * rather than perfect, so both are refused rather than projected.
 * @param {string[]} ids
 * @param {number} totalMarksLost
 * @param {number} testsWithMistakes
 * @returns {string | null}
 */
function projectionBlocker(ids, totalMarksLost, testsWithMistakes) {
  if (ids.length < 2) {
    return (
      'Not enough history to project: at least 2 tests are needed, and ' +
      `${ids.length} ${ids.length === 1 ? 'is' : 'are'} recorded.`
    );
  }
  if (totalMarksLost === 0) {
    return 'No mistakes recorded across these tests, so there is no marks-lost trend to project.';
  }
  if (testsWithMistakes < 2) {
    return 'Mistakes are recorded in only 1 test, so there is no trend to project from yet.';
  }
  return null;
}

/**
 * Cap for the projection: the latest test's maximum marks, for a
 * single student only — a whole class can legitimately lose more
 * marks in total than one test is worth.
 * @param {(string | { id: string, totalMarks?: number })[] | undefined} tests
 * @param {string | undefined} studentId
 * @returns {number | null}
 */
function projectionCap(tests, studentId) {
  const latest = Array.isArray(tests) ? tests[tests.length - 1] : undefined;
  if (!studentId || !latest || typeof latest !== 'object') return null;
  return typeof latest.totalMarks === 'number' && latest.totalMarks > 0 ? latest.totalMarks : null;
}

/**
 * Project marks lost in the next test from the recorded history.
 *
 * Method (deterministic, no randomness): total the marks lost in each
 * test in the given order (optionally for one student only), fit an
 * ordinary least-squares line of marks lost against test position
 * (0, 1, 2, …), and read the line one step past the latest test. The
 * projection is floored at 0 and, for a single student whose test
 * objects carry totalMarks, capped at the latest test's maximum
 * marks. The range is ± 1 residual standard deviation around the
 * projection.
 *
 * Honest insufficient-data cases return sufficient: false with a
 * reason instead of a number: fewer than 2 tests in the history, no
 * mistakes recorded at all, or mistakes in only one test.
 * @param {import('./profile.js').ClassifiedMistake[]} mistakes
 * @param {(string | { id: string, totalMarks?: number })[] | undefined} [tests]
 *   test order; defaults to the tests in the log. Pass the real roster
 *   of tests so tests with no logged mistakes still count as 0.
 * @param {string} [studentId] scope to one student; omit for the whole log
 * @returns {NextTestProjection}
 */
export function projectNextTest(mistakes, tests, studentId) {
  const scoped = (mistakes ?? []).filter((m) => !studentId || m.studentId === studentId);
  const ids = orderedTestIds(scoped, tests);
  const perTest = improvementByTest(scoped, ids).map(({ testId, count, marksLost }) => ({
    testId,
    count,
    marksLost
  }));
  const base = {
    studentId: studentId ?? null,
    testsUsed: ids.length,
    perTest,
    projectedMarksLost: null,
    rangeLow: null,
    rangeHigh: null,
    residualStdDev: null,
    slopeMarksLostPerTest: null,
    improvementRatePerTest: null,
    direction: null,
    lastTestMarksLost: perTest.length > 0 ? (perTest[perTest.length - 1]?.marksLost ?? null) : null,
    averageMarksLostPerTest: null,
    topTopics: [],
    assumptions: [...PROJECTION_ASSUMPTIONS]
  };
  const totalMarksLost = perTest.reduce((sum, t) => sum + t.marksLost, 0);
  const blocker = projectionBlocker(ids, totalMarksLost, perTest.filter((t) => t.count > 0).length);
  if (blocker) return { ...base, sufficient: false, reason: blocker };

  const { slope, intercept, meanY, residualStdDev } = fitTrendLine(perTest, totalMarksLost);
  const cap = projectionCap(tests, studentId);
  let projected = Math.max(0, intercept + slope * perTest.length);
  if (cap !== null) projected = Math.min(projected, cap);

  return {
    ...base,
    sufficient: true,
    reason: null,
    projectedMarksLost: round1(projected),
    rangeLow: round1(Math.max(0, projected - residualStdDev)),
    rangeHigh: round1(
      cap !== null ? Math.min(cap, projected + residualStdDev) : projected + residualStdDev
    ),
    residualStdDev: round1(residualStdDev),
    slopeMarksLostPerTest: round2(slope),
    improvementRatePerTest: round2(-slope),
    direction: slope < -0.05 ? 'improving' : slope > 0.05 ? 'worsening' : 'flat',
    averageMarksLostPerTest: round1(meanY),
    topTopics: projectionTopTopics(scoped, ids, totalMarksLost)
  };
}

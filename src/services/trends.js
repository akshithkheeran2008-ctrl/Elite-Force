/**
 * @file Performance trends over the recorded mistake log.
 * Every function here is pure and every number it returns is a count or a
 * sum over the log (or a delta between two such sums) — nothing is
 * estimated, predicted, or hardcoded. A delta is always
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

import { useMemo } from 'react';
import { Flag, Repeat, TrendingUp } from 'lucide-react';
import { ERROR_TYPES, ERROR_TYPE_LABELS, studentName, testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { errorProfile, trendByTest } from '../services/profile.js';
import { improvementByTest, projectNextTest, subjectTrends } from '../services/trends.js';
import { BarRow, Panel, StatCard, TypeBadge } from '../components/ui.jsx';
import { filterMistakesForRole, scopedStudentId } from '../services/access.js';
import { useAuthSafe } from './roleDashboardShared.jsx';

/** A flagged pattern: one student's top error type is >=50% of their mistakes. */
function flaggedPatterns(profiles) {
  return profiles
    .filter((p) => p.topTypeSharePct >= 50 && p.byType[p.topType].count >= 8)
    .map((p) => ({
      studentId: p.studentId,
      type: p.topType,
      count: p.byType[p.topType].count,
      sharePct: p.topTypeSharePct,
      marksLost: p.topTypeMarksLost,
      topic: p.byTopic[0]?.topic ?? '—'
    }));
}

export default function PatternsPage() {
  const {
    mistakes: allMistakes,
    classProfile: classProfileAll,
    trend: trendAll,
    profiles: profilesAll,
    students,
    tests,
    connected,
    loading,
    assignedStudentIds
  } = useApp();
  const { profile: authProfile } = useAuthSafe();
  // Students and parents see ONLY their own (or their child's)
  // patterns: every class-wide number below is recomputed from their
  // scoped mistakes. Teachers see the whole assigned class.
  const isScopedView = authProfile?.role === 'student' || authProfile?.role === 'parent';
  const scopedMistakes = useMemo(
    () =>
      /** @type {import('../services/profile.js').ClassifiedMistake[]} */ (
        filterMistakesForRole(allMistakes, authProfile, students, assignedStudentIds)
      ),
    [allMistakes, authProfile, students, assignedStudentIds]
  );
  const scopedProfile = useMemo(() => errorProfile(scopedMistakes, 'ALL'), [scopedMistakes]);
  const scopedTrend = useMemo(() => trendByTest(scopedMistakes), [scopedMistakes]);
  const scopedProfiles = useMemo(() => {
    const id = scopedStudentId(authProfile);
    return id ? [errorProfile(scopedMistakes, id)] : [];
  }, [scopedMistakes, authProfile]);
  const mistakes = isScopedView ? scopedMistakes : allMistakes;
  const classProfile = isScopedView ? scopedProfile : classProfileAll;
  const trend = isScopedView ? scopedTrend : trendAll;
  const profiles = isScopedView ? scopedProfiles : profilesAll;
  const flagged = useMemo(() => flaggedPatterns(profiles), [profiles]);
  const maxTestMarks = Math.max(...trend.map((t) => t.marksLost), 1);
  const totalByType = Object.values(classProfile.byType).reduce((s, r) => s + r.count, 0);
  // The real roster from context (seeded in demo, loaded records when
  // connected) drives every per-test number below — never the seeded
  // TESTS list directly.
  const testIds = useMemo(() => tests.map((t) => t.id), [tests]);
  const byTest = useMemo(() => improvementByTest(mistakes, testIds), [mistakes, testIds]);
  const subjTrends = useMemo(() => subjectTrends(mistakes, testIds), [mistakes, testIds]);
  // Deterministic next-test projection (estimate) over the same scoped
  // mistakes the rest of this page shows: the student's own history in
  // the scoped view, the whole class for teachers.
  const projection = useMemo(
    () =>
      projectNextTest(
        mistakes,
        tests,
        isScopedView ? (scopedStudentId(authProfile) ?? undefined) : undefined
      ),
    [mistakes, tests, isScopedView, authProfile]
  );
  const rosterLoading = Boolean(connected && loading);
  // Non-null whenever projection.sufficient; 0 keeps the type checker
  // (and the flat-trend wording) happy in the insufficient branch.
  const improvementRate = projection.improvementRatePerTest ?? 0;
  /** Real roster names first; seeded lookup only as a demo fall-back. */
  const nameOfStudent = (id) => students.find((s) => s.id === id)?.name ?? studentName(id);
  const nameOfTest = (id) => tests.find((t) => t.id === id)?.name ?? testName(id);
  const maxCellMarks = Math.max(...subjTrends.flatMap((s) => s.perTest.map((p) => p.marksLost)), 1);
  const topTopic = classProfile.byTopic[0];
  /** @param {number | null} n */
  function signedOrFirst(n) {
    return n === null ? 'first test' : `${n > 0 ? '+' : ''}${n} marks vs previous test`;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-paper">Patterns &amp; Trends</h1>
        <p className="mt-1 text-sm text-mist/70">
          {isScopedView
            ? `Your patterns only — ${nameOfStudent(scopedStudentId(authProfile) ?? '')}: which errors repeat, which topics keep costing marks, and whether things are improving test by test. Measured from ${mistakes.length} recorded mistakes.`
            : `Class-wide patterns: which errors repeat, which topics keep costing marks, and whether things are improving test by test. Measured from ${mistakes.length} recorded mistakes.`}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Dominant error type"
          value={ERROR_TYPE_LABELS[classProfile.topType]}
          sub={`${classProfile.topTypeMarksLost} of ${classProfile.totalMarksLost} marks lost`}
          icon={Flag}
          accent="text-lilac"
        />
        <StatCard
          label={isScopedView ? 'Repeat topics (mine)' : 'Repeat topics (class)'}
          value={classProfile.repeatTopics.length}
          sub="Topics wrong 3+ times across the class"
          icon={Repeat}
          accent="text-neon-green"
        />
        <StatCard
          label="Flagged patterns"
          value={flagged.length}
          sub="Students whose top error is ≥50% of their mistakes"
          icon={TrendingUp}
          accent="text-ultra-pink"
        />
      </div>

      <Panel
        title="Flagged patterns"
        subtitle="Computed live: a student is flagged when one error type is at least half of all their mistakes."
      >
        {flagged.length === 0 ? (
          <p className="text-sm text-mist/70">No student currently meets the flag threshold.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {flagged.map((f) => (
              <div key={f.studentId} className="rounded-xl border border-mist/20 bg-mist/10 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-paper">{nameOfStudent(f.studentId)}</p>
                  <TypeBadge type={f.type} />
                </div>
                <p className="mt-2 text-sm text-mist/70">
                  {f.count} {ERROR_TYPE_LABELS[f.type].toLowerCase()} mistakes — {f.sharePct}% of
                  their mistakes, {f.marksLost} marks lost. Concentrated in {f.topic}.
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title={isScopedView ? 'Error-type mix (mine)' : 'Error-type mix (class)'}
          subtitle={`${totalByType} mistakes in total.`}
        >
          {ERROR_TYPES.map((t) => (
            <BarRow
              key={t}
              label={ERROR_TYPE_LABELS[t]}
              value={classProfile.byType[t].count}
              max={Math.max(...Object.values(classProfile.byType).map((r) => r.count), 1)}
              display={`${classProfile.byType[t].count} mistakes · ${classProfile.byType[t].marksLost} marks · ${classProfile.byType[t].sharePct}%`}
              barClass={
                t === 'conceptual'
                  ? 'bg-ultra-pink'
                  : t === 'careless'
                    ? 'bg-neon-orange'
                    : t === 'time-pressure'
                      ? 'bg-teal-blue'
                      : 'bg-lilac'
              }
            />
          ))}
        </Panel>
        <Panel
          title="Trend by test"
          subtitle={
            isScopedView
              ? 'Marks lost per test, my mistakes only. Change is vs the previous test; negative means fewer marks lost.'
              : 'Marks lost per test, whole class. Change is vs the previous test; negative means fewer marks lost.'
          }
        >
          {byTest.map((t) => (
            <BarRow
              key={t.testId}
              label={nameOfTest(t.testId)}
              value={t.marksLost}
              max={maxTestMarks}
              display={`${t.count} mistakes · ${t.marksLost} marks · ${signedOrFirst(t.deltaMarksLost)}`}
            />
          ))}
        </Panel>
      </div>

      <Panel
        title="Projected next test (estimate)"
        subtitle={
          isScopedView
            ? 'A straight-line trend of your marks lost per test, continued one test ahead. An estimate, not a measured score.'
            : 'A straight-line trend of class marks lost per test, continued one test ahead. An estimate, not a measured score.'
        }
      >
        {rosterLoading ? (
          <p className="text-sm text-mist/70">Loading students and tests…</p>
        ) : !projection.sufficient ? (
          <p className="text-sm text-mist/70">
            No projection yet. {projection.reason} Record mistakes across at least 2 tests and this
            card will show an estimate with its assumptions.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
              <p className="text-sm text-mist/70">
                Projected marks lost next test (estimate):{' '}
                <span className="font-mono text-lg font-semibold text-paper">
                  {projection.projectedMarksLost}
                </span>{' '}
                <span className="font-mono text-paper">
                  (range {projection.rangeLow}–{projection.rangeHigh})
                </span>
              </p>
              <p className="text-sm text-mist/70">
                Trend:{' '}
                <span className="font-mono text-paper">
                  {improvementRate > 0
                    ? `${improvementRate} fewer marks lost per test`
                    : improvementRate < 0
                      ? `${Math.abs(improvementRate)} more marks lost per test`
                      : 'flat — no change per test'}
                </span>{' '}
                ({projection.direction})
              </p>
              <p className="text-sm text-mist/70">
                Latest test measured:{' '}
                <span className="font-mono text-paper">{projection.lastTestMarksLost}</span> marks
                lost · average{' '}
                <span className="font-mono text-paper">{projection.averageMarksLostPerTest}</span>{' '}
                per test over {projection.testsUsed} tests
              </p>
            </div>
            {projection.topTopics.length > 0 ? (
              <p className="text-sm text-mist/70">
                Topics driving this level:{' '}
                {projection.topTopics.map((t, i) => (
                  <span key={`${t.subject}-${t.topic}`}>
                    {i > 0 ? ' · ' : ''}
                    <span className="font-medium text-paper">
                      {t.topic} ({t.subject})
                    </span>{' '}
                    <span className="font-mono text-paper">{t.marksLost}</span> marks, {t.sharePct}%
                    of marks lost
                  </span>
                ))}
                .
              </p>
            ) : null}
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-mist/70">
                Assumptions behind the estimate
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-mist/70">
                {projection.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Panel>

      <Panel
        title="Subject-wise trends by test"
        subtitle="For each subject, marks lost in each test — measured from recorded mistakes."
      >
        {subjTrends.length === 0 ? (
          <p className="text-sm text-mist/70">No mistakes recorded yet.</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {subjTrends.map((s) => (
              <div key={s.subject}>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-paper">{s.subject}</span>
                  <span className="font-mono text-xs text-mist/70">
                    {s.totalCount} mistakes · {s.totalMarksLost} marks in total
                  </span>
                </div>
                {s.perTest.map((p) => (
                  <BarRow
                    key={p.testId}
                    label={nameOfTest(p.testId)}
                    value={p.marksLost}
                    max={maxCellMarks}
                    display={`${p.count} mistakes · ${p.marksLost} marks`}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-mist/70">
          Measured from {mistakes.length} recorded mistakes.
        </p>
      </Panel>

      <Panel
        title={isScopedView ? 'Costliest topics (mine)' : 'Costliest topics (class)'}
        subtitle="Topics ranked by marks lost."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-mist/70">
                <th className="py-2">Topic</th>
                <th className="py-2">Subject</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">
                  {isScopedView ? 'Share of my marks' : 'Share of class marks'}
                </th>
              </tr>
            </thead>
            <tbody>
              {classProfile.byTopic.slice(0, 10).map((row) => (
                <tr key={`${row.subject}-${row.topic}`} className="border-t border-mist/20">
                  <td className="py-2 font-medium text-paper">{row.topic}</td>
                  <td className="py-2 text-mist/70">{row.subject}</td>
                  <td className="py-2 font-mono text-mist/70">{row.count}</td>
                  <td className="py-2 font-mono text-paper">
                    <span
                      className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ultra-pink"
                      aria-hidden="true"
                    />
                    {row.marksLost}
                  </td>
                  <td className="py-2">
                    <span className="font-mono text-xs text-mist/70">
                      {Math.round(
                        (row.marksLost / Math.max(classProfile.totalMarksLost, 1)) * 1000
                      ) / 10}
                      %
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-mist/70">
          {mistakes.length} mistakes analysed. Measured from recorded mistakes. The costliest topic
          is{' '}
          {topTopic
            ? `${topTopic.topic} (${topTopic.subject}) at ${topTopic.marksLost} marks from ${topTopic.count} mistakes`
            : '— no topics recorded yet'}
          .
        </p>
      </Panel>
    </div>
  );
}

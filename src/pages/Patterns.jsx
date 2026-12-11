import { useMemo } from 'react';
import { Flag, Repeat, TrendingUp } from 'lucide-react';
import { ERROR_TYPES, ERROR_TYPE_LABELS, TESTS, studentName, testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { errorProfile, trendByTest } from '../services/profile.js';
import { improvementByTest, subjectTrends } from '../services/trends.js';
import { BarRow, Panel, StatCard, TypeBadge } from '../components/ui.jsx';
import { filterMistakesForRole, scopedStudentId } from '../services/access.js';
import { useAuthSafe } from './roleDashboardShared.jsx';

/** A flagged pattern: one student's top error type is >=50% of their mistakes. */
const TEST_IDS = TESTS.map((t) => t.id);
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
  const scopedProfile = useMemo(
    () => errorProfile(scopedMistakes, 'ALL'),
    [scopedMistakes]
  );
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
  const byTest = useMemo(() => improvementByTest(mistakes, TEST_IDS), [mistakes]);
  const subjTrends = useMemo(() => subjectTrends(mistakes, TEST_IDS), [mistakes]);
  const maxCellMarks = Math.max(...subjTrends.flatMap((s) => s.perTest.map((p) => p.marksLost)), 1);
  const topTopic = classProfile.byTopic[0];
  /** @param {number | null} n */
  function signedOrFirst(n) {
    return n === null ? 'first test' : `${n > 0 ? '+' : ''}${n} marks vs previous test`;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#211922]">Patterns &amp; Trends</h1>
        <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">
          {isScopedView
            ? `Your patterns only — ${studentName(scopedStudentId(authProfile) ?? '')}: which errors repeat, which topics keep costing marks, and whether things are improving test by test. Measured from ${mistakes.length} recorded mistakes.`
            : `Class-wide patterns: which errors repeat, which topics keep costing marks, and whether things are improving test by test. Measured from ${mistakes.length} recorded mistakes.`}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Dominant error type"
          value={ERROR_TYPE_LABELS[classProfile.topType]}
          sub={`${classProfile.topTypeMarksLost} of ${classProfile.totalMarksLost} marks lost`}
          icon={Flag}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label={isScopedView ? 'Repeat topics (mine)' : 'Repeat topics (class)'}
          value={classProfile.repeatTopics.length}
          sub="Topics wrong 3+ times across the class"
          icon={Repeat}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Flagged patterns"
          value={flagged.length}
          sub="Students whose top error is ≥50% of their mistakes"
          icon={TrendingUp}
          accent="text-[rgba(33,25,34,0.6)]"
        />
      </div>

      <Panel
        title="Flagged patterns"
        subtitle="Computed live: a student is flagged when one error type is at least half of all their mistakes."
      >
        {flagged.length === 0 ? (
          <p className="text-sm text-[rgba(33,25,34,0.6)]">No student currently meets the flag threshold.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {flagged.map((f) => (
              <div key={f.studentId} className="rounded-xl border border-[#EFEFEF] bg-[#EFEFEF] p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-[#211922]">{studentName(f.studentId)}</p>
                  <TypeBadge type={f.type} />
                </div>
                <p className="mt-2 text-sm text-[rgba(33,25,34,0.6)]">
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
                  ? 'bg-[#B42318]'
                  : t === 'careless'
                    ? 'bg-[#B54708]'
                    : t === 'time-pressure'
                      ? 'bg-[#175CD3]'
                      : 'bg-[#6941C6]'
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
              label={testName(t.testId)}
              value={t.marksLost}
              max={maxTestMarks}
              display={`${t.count} mistakes · ${t.marksLost} marks · ${signedOrFirst(t.deltaMarksLost)}`}
            />
          ))}
        </Panel>
      </div>

      <Panel
        title="Subject-wise trends by test"
        subtitle="For each subject, marks lost in each test — measured from recorded mistakes."
      >
        {subjTrends.length === 0 ? (
          <p className="text-sm text-[rgba(33,25,34,0.6)]">No mistakes recorded yet.</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {subjTrends.map((s) => (
              <div key={s.subject}>
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-[#211922]">{s.subject}</span>
                  <span className="font-mono text-xs text-[rgba(33,25,34,0.6)]">
                    {s.totalCount} mistakes · {s.totalMarksLost} marks in total
                  </span>
                </div>
                {s.perTest.map((p) => (
                  <BarRow
                    key={p.testId}
                    label={testName(p.testId)}
                    value={p.marksLost}
                    max={maxCellMarks}
                    display={`${p.count} mistakes · ${p.marksLost} marks`}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-[rgba(33,25,34,0.6)]">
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
              <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                <th className="py-2">Topic</th>
                <th className="py-2">Subject</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">{isScopedView ? 'Share of my marks' : 'Share of class marks'}</th>
              </tr>
            </thead>
            <tbody>
              {classProfile.byTopic.slice(0, 10).map((row) => (
                <tr key={`${row.subject}-${row.topic}`} className="border-t border-[#EFEFEF]">
                  <td className="py-2 font-medium text-[#211922]">{row.topic}</td>
                  <td className="py-2 text-[rgba(33,25,34,0.6)]">{row.subject}</td>
                  <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{row.count}</td>
                  <td className="py-2 font-mono text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{row.marksLost}</td>
                  <td className="py-2">
                    <span className="font-mono text-xs text-[rgba(33,25,34,0.6)]">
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
        <p className="mt-3 text-xs text-[rgba(33,25,34,0.6)]">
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

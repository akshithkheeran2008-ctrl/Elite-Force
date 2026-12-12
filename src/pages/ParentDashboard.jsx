/**
 * @file Parent dashboard.
 *
 * Only the linked child's data (scopedStudentId = profile.student_id).
 * With no linked child it shows an honest empty state — never another
 * child's data, never a fallback to S01. Marks scored are derived as
 * test totalMarks − marks lost and labelled as such.
 */
import { useMemo } from 'react';
import { AlertTriangle, BookOpen, Repeat, Target, TrendingDown } from 'lucide-react';
import { ERROR_TYPE_LABELS, TESTS, studentName, testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { errorProfile } from '../services/profile.js';
import { fixPlan } from '../services/fixPlan.js';
import { comparePeriods, improvementByTest } from '../services/trends.js';
import { BarRow, Panel, StatCard } from '../components/ui.jsx';
import { filterMistakesForRole, scopedStudentId } from '../services/access.js';
import { FeedbackList, FixPlanSteps, NoLinkedStudent } from './roleDashboardShared.jsx';

const TEST_IDS = TESTS.map((t) => t.id);
const DEMO_LABEL = 'Demo — simulated data only';

/** @param {number} n */
function signed(n) {
  return `${n > 0 ? '+' : ''}${n}`;
}

export default function ParentDashboard() {
  const { mistakes, students, feedback: feedbackAll = [] } = useApp();
  const { profile } = useAuth();
  const scopedId = scopedStudentId(profile);

  const childMistakes = useMemo(
    () =>
      /** @type {import('../services/profile.js').ClassifiedMistake[]} */ (
        filterMistakesForRole(mistakes, profile, students, undefined)
      ),
    [mistakes, profile, students]
  );
  const childProfile = useMemo(
    () => errorProfile(childMistakes, scopedId ?? ''),
    [childMistakes, scopedId]
  );
  const plan = useMemo(() => fixPlan(childProfile, childMistakes), [childProfile, childMistakes]);
  const byTest = useMemo(() => improvementByTest(childMistakes, TEST_IDS), [childMistakes]);
  const latestTest = byTest[byTest.length - 1];
  const previousTest = byTest[byTest.length - 2];
  const periodComparison = useMemo(
    () =>
      latestTest && previousTest
        ? comparePeriods(childMistakes, [previousTest.testId], [latestTest.testId])
        : null,
    [childMistakes, latestTest, previousTest]
  );
  const childFeedback = useMemo(
    () => feedbackAll.filter((f) => f.studentId === scopedId),
    [feedbackAll, scopedId]
  );
  const latestPerTest = childProfile.perTest[childProfile.perTest.length - 1];
  const latestTestRecord = latestPerTest
    ? TESTS.find((t) => t.id === latestPerTest.testId)
    : null;
  const latestScore =
    latestPerTest && latestTestRecord
      ? `${latestTestRecord.totalMarks - latestPerTest.marksLost} / ${latestTestRecord.totalMarks}`
      : '—';

  if (!scopedId) return <NoLinkedStudent who="child" />;

  const name = studentName(scopedId);
  const costliestTopic = childProfile.byTopic[0];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-paper">Parent Dashboard</h1>
        <p className="mt-1 text-sm leading-relaxed break-words text-mist/70">
          {name}&apos;s progress · {DEMO_LABEL}. Only your linked child&apos;s data is shown here.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Child's mistakes"
          value={childProfile.totalMistakes}
          sub={`${childProfile.totalMarksLost} marks lost in total`}
          icon={Target}
          accent="text-lilac"
        />
        <StatCard
          label="Child's marks lost"
          value={childProfile.totalMarksLost}
          sub={`${childProfile.avgMarksLostPerMistake} per mistake on average`}
          icon={TrendingDown}
          accent="text-neon-green"
        />
        <StatCard
          label="Top error type"
          value={ERROR_TYPE_LABELS[childProfile.topType]}
          sub={`${childProfile.topTypeMarksLost} marks · ${childProfile.topTypeSharePct}% of mistakes`}
          icon={AlertTriangle}
          accent="text-ultra-pink"
        />
        <StatCard
          label="Costliest topic"
          value={costliestTopic ? costliestTopic.topic : '—'}
          sub={
            costliestTopic
              ? `${costliestTopic.marksLost} marks lost · ${costliestTopic.subject}`
              : 'No mistakes recorded yet'
          }
          icon={BookOpen}
          accent="text-neon-orange"
        />
        <StatCard
          label="Latest test score"
          value={latestScore}
          sub={
            latestPerTest && latestTestRecord
              ? `Score (${latestTestRecord.totalMarks} − marks lost) · ${testName(latestPerTest.testId)}`
              : 'No test recorded yet'
          }
          icon={TrendingDown}
          accent="text-teal-blue"
        />
        <StatCard
          label="Repeat topics"
          value={childProfile.repeatTopics.length}
          sub="Topics wrong 3+ times"
          icon={Repeat}
          accent="text-lemon"
        />
      </div>

      <Panel
        title="Progress by test"
        subtitle="Marks lost per test, and the score derived from it (test total minus marks lost)."
      >
        {childProfile.perTest.length === 0 ? (
          <p className="text-sm text-mist/70">No tests recorded yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-mist/70">
                  <th className="py-2">Test</th>
                  <th className="py-2">Date</th>
                  <th className="py-2">Mistakes</th>
                  <th className="py-2">Marks lost</th>
                  <th className="py-2">Score (total − marks lost)</th>
                </tr>
              </thead>
              <tbody>
                {childProfile.perTest.map((row) => {
                  const test = TESTS.find((t) => t.id === row.testId);
                  const total = test?.totalMarks ?? 240;
                  return (
                    <tr key={row.testId} className="border-t border-mist/20">
                      <td className="py-2 font-medium text-paper">{testName(row.testId)}</td>
                      <td className="py-2 text-mist/70">{test?.date ?? '—'}</td>
                      <td className="py-2 font-mono text-mist/70">{row.count}</td>
                      <td className="py-2 font-mono text-paper"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ultra-pink" aria-hidden="true" />{row.marksLost}</td>
                      <td className="py-2 font-mono text-paper">
                        <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-paper" aria-hidden="true" />
                        {total - row.marksLost} / {total}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {periodComparison && latestTest && previousTest ? (
          <p className="mt-3 text-sm text-mist/70">
            Previous test vs latest test: marks lost{' '}
            <span className="font-mono">{periodComparison.earlier.marksLost}</span> →{' '}
            <span className="font-mono">{periodComparison.later.marksLost}</span>{' '}
            <span className="font-mono text-mist/70">
              ({signed(periodComparison.deltaMarksLost)})
            </span>{' '}
            · mistakes <span className="font-mono">{periodComparison.earlier.count}</span> →{' '}
            <span className="font-mono">{periodComparison.later.count}</span>{' '}
            <span className="font-mono text-mist/70">
              ({signed(periodComparison.deltaCount)})
            </span>{' '}
            <span className="text-mist/70">
              ({testName(previousTest.testId)} → {testName(latestTest.testId)}; negative means fewer
              marks lost)
            </span>
          </p>
        ) : (
          <p className="mt-3 text-sm text-mist/70">
            At least two recorded tests are needed to show progress.
          </p>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Weak areas" subtitle="Subjects ranked by marks lost.">
          {childProfile.bySubject.length === 0 ? (
            <p className="text-sm text-mist/70">No mistakes recorded yet.</p>
          ) : (
            childProfile.bySubject.map((row) => (
              <BarRow
                key={row.subject}
                label={row.subject}
                value={row.marksLost}
                max={Math.max(...childProfile.bySubject.map((r) => r.marksLost), 1)}
                display={`${row.count} mistakes · ${row.marksLost} marks`}
              />
            ))
          )}
        </Panel>
        <Panel title="Repeated mistakes" subtitle="Topics wrong 3+ times — a pattern, not bad luck.">
          {childProfile.repeatTopics.length === 0 ? (
            <p className="text-sm text-mist/70">No topic repeated 3+ times yet.</p>
          ) : (
            <ul className="space-y-2 text-sm text-mist/70">
              {childProfile.repeatTopics.map((row) => (
                <li key={`${row.subject}-${row.topic}`} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
                  <span className="min-w-0 break-words">
                    {row.topic} <span className="text-mist/70">({row.subject})</span>
                  </span>
                  <span className="shrink-0 font-mono text-xs">
                    ×{row.count} · {row.marksLost} marks
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel
        title="Teacher feedback"
        subtitle="What your child's teacher wrote, newest first."
      >
        <FeedbackList
          feedback={childFeedback}
          emptyText="No feedback from the teacher yet."
        />
      </Panel>

      <Panel
        title="How to help"
        subtitle="Improvement suggestions built from your child's own mistakes."
      >
        <FixPlanSteps plan={plan} />
      </Panel>
    </div>
  );
}

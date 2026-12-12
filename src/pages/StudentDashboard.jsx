/**
 * @file Student dashboard ("My Dashboard").
 *
 * Only the signed-in student's own data, enforced through the role
 * scoping helpers: every number is derived from that student's own
 * mistakes in the live log (errorProfile / trends / fixPlan). Marks
 * scored are NOT stored anywhere — they are derived as
 * test totalMarks − marks lost, and labelled as such.
 */
import { useMemo } from 'react';
import { AlertTriangle, BookOpen, Repeat, Target, TrendingDown } from 'lucide-react';
import { ERROR_TYPE_LABELS, TESTS, studentName, testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { errorProfile } from '../services/profile.js';
import { fixPlan } from '../services/fixPlan.js';
import { comparePeriods, improvementByTest, subjectTrends } from '../services/trends.js';
import { BarRow, Panel, StatCard, TypeBadge } from '../components/ui.jsx';
import { filterMistakesForRole, scopedStudentId } from '../services/access.js';
import { FeedbackList, FixPlanSteps, NoLinkedStudent } from './roleDashboardShared.jsx';

const TEST_IDS = TESTS.map((t) => t.id);
const DEMO_LABEL = 'Demo — simulated data only';

/** @param {number} n */
function signed(n) {
  return `${n > 0 ? '+' : ''}${n}`;
}

export default function StudentDashboard() {
  const { mistakes, students, feedback: feedbackAll = [] } = useApp();
  const { profile } = useAuth();
  const scopedId = scopedStudentId(profile);

  const ownMistakes = useMemo(
    () =>
      /** @type {import('../services/profile.js').ClassifiedMistake[]} */ (
        filterMistakesForRole(mistakes, profile, students, undefined)
      ),
    [mistakes, profile, students]
  );
  const myProfile = useMemo(
    () => errorProfile(ownMistakes, scopedId ?? ''),
    [ownMistakes, scopedId]
  );
  const plan = useMemo(() => fixPlan(myProfile, ownMistakes), [myProfile, ownMistakes]);
  const byTest = useMemo(() => improvementByTest(ownMistakes, TEST_IDS), [ownMistakes]);
  const latestTest = byTest[byTest.length - 1];
  const previousTest = byTest[byTest.length - 2];
  const periodComparison = useMemo(
    () =>
      latestTest && previousTest
        ? comparePeriods(ownMistakes, [previousTest.testId], [latestTest.testId])
        : null,
    [ownMistakes, latestTest, previousTest]
  );
  const subjTrends = useMemo(() => subjectTrends(ownMistakes, TEST_IDS), [ownMistakes]);
  const myFeedback = useMemo(
    () => feedbackAll.filter((f) => f.studentId === scopedId),
    [feedbackAll, scopedId]
  );
  const maxSubjectMarks = Math.max(...myProfile.bySubject.map((r) => r.marksLost), 1);
  const latestPerTest = myProfile.perTest[myProfile.perTest.length - 1];
  const latestTestRecord = latestPerTest
    ? TESTS.find((t) => t.id === latestPerTest.testId)
    : null;

  if (!scopedId) return <NoLinkedStudent who="student" />;

  const name = studentName(scopedId);
  const costliestTopic = myProfile.byTopic[0];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-paper">My Dashboard</h1>
        <p className="mt-1 text-sm leading-relaxed break-words text-mist/85">
          {name} · {DEMO_LABEL}. Only your own mistakes are shown here — nothing from any other
          student.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="My mistakes"
          value={myProfile.totalMistakes}
          sub={`${myProfile.totalMarksLost} marks lost in total`}
          icon={Target}
          accent="text-lilac"
        />
        <StatCard
          label="My marks lost"
          value={myProfile.totalMarksLost}
          sub={`${myProfile.avgMarksLostPerMistake} per mistake on average`}
          icon={TrendingDown}
          accent="text-neon-green"
        />
        <StatCard
          label="My top error type"
          value={ERROR_TYPE_LABELS[myProfile.topType]}
          sub={`${myProfile.topTypeMarksLost} marks · ${myProfile.topTypeSharePct}% of my mistakes`}
          icon={AlertTriangle}
          accent="text-ultra-pink"
        />
        <StatCard
          label="My costliest topic"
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
          label="My repeat topics"
          value={myProfile.repeatTopics.length}
          sub="Topics I got wrong 3+ times"
          icon={Repeat}
          accent="text-teal-blue"
        />
        <StatCard
          label="Latest test score"
          value={
            latestPerTest && latestTestRecord
              ? `${latestTestRecord.totalMarks - latestPerTest.marksLost} / ${latestTestRecord.totalMarks}`
              : '—'
          }
          sub={
            latestPerTest && latestTestRecord
              ? `Score (${latestTestRecord.totalMarks} − marks lost) · ${testName(latestPerTest.testId)}`
              : 'No test recorded yet'
          }
          icon={TrendingDown}
          accent="text-lemon"
        />
      </div>

      <Panel
        title="Exam history"
        subtitle="Score is derived from the mistake log: test total minus marks lost — it is not a stored score."
      >
        {myProfile.perTest.length === 0 ? (
          <p className="text-sm text-mist/85">No tests recorded yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-mist/85">
                  <th className="py-2">Test</th>
                  <th className="py-2">Date</th>
                  <th className="py-2">Mistakes</th>
                  <th className="py-2">Marks lost</th>
                  <th className="py-2">Score (total − marks lost)</th>
                </tr>
              </thead>
              <tbody>
                {myProfile.perTest.map((row) => {
                  const test = TESTS.find((t) => t.id === row.testId);
                  const total = test?.totalMarks ?? 240;
                  return (
                    <tr key={row.testId} className="border-t border-mist/20">
                      <td className="py-2 font-medium text-paper">{testName(row.testId)}</td>
                      <td className="py-2 text-mist/85">{test?.date ?? '—'}</td>
                      <td className="py-2 font-mono text-mist/85">{row.count}</td>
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
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Progress — previous test vs latest test"
          subtitle="Measured from my own recorded mistakes. A negative change means fewer marks lost, which is an improvement."
        >
          {periodComparison && latestTest && previousTest ? (
            <div className="space-y-3">
              <p className="text-sm text-mist/85">
                Marks lost: <span className="font-mono">{periodComparison.earlier.marksLost}</span>{' '}
                → <span className="font-mono">{periodComparison.later.marksLost}</span>{' '}
                <span className="font-mono text-mist/85">
                  ({signed(periodComparison.deltaMarksLost)})
                </span>
              </p>
              <p className="text-sm text-mist/85">
                Mistakes: <span className="font-mono">{periodComparison.earlier.count}</span> →{' '}
                <span className="font-mono">{periodComparison.later.count}</span>{' '}
                <span className="font-mono text-mist/85">
                  ({signed(periodComparison.deltaCount)})
                </span>
              </p>
              <p className="text-xs text-mist/85">
                {testName(previousTest.testId)} → {testName(latestTest.testId)}
              </p>
            </div>
          ) : (
            <p className="text-sm text-mist/85">
              At least two recorded tests are needed to show progress.
            </p>
          )}
        </Panel>
        <Panel title="Marks lost per subject" subtitle="Where my marks are leaking.">
          {subjTrends.length === 0 ? (
            <p className="text-sm text-mist/85">No mistakes recorded yet.</p>
          ) : (
            subjTrends.map((s) => (
              <BarRow
                key={s.subject}
                label={s.subject}
                value={s.totalMarksLost}
                max={maxSubjectMarks}
                display={`${s.totalCount} mistakes · ${s.totalMarksLost} marks`}
              />
            ))
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Weak subjects" subtitle="Ranked by marks lost.">
          {myProfile.bySubject.length === 0 ? (
            <p className="text-sm text-mist/85">No mistakes recorded yet.</p>
          ) : (
            <ul className="space-y-2 text-sm text-mist/85">
              {myProfile.bySubject.map((row) => (
                <li key={row.subject} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
                  <span className="min-w-0 break-words">{row.subject}</span>
                  <span className="shrink-0 font-mono text-xs">
                    {row.count} mistakes · {row.marksLost} marks
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Repeated mistakes" subtitle="Topics wrong 3+ times — a pattern, not bad luck.">
          {myProfile.repeatTopics.length === 0 ? (
            <p className="text-sm text-mist/85">
              No topic repeated 3+ times yet — keep it that way.
            </p>
          ) : (
            <ul className="space-y-2 text-sm text-mist/85">
              {myProfile.repeatTopics.map((row) => (
                <li key={`${row.subject}-${row.topic}`} className="flex flex-wrap justify-between gap-x-2 gap-y-0.5">
                  <span className="min-w-0 break-words">
                    {row.topic} <span className="text-mist/85">({row.subject})</span>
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
        title="My recommendations"
        subtitle="Built from my own mistakes — the topics that cost the most marks first."
      >
        <FixPlanSteps plan={plan} />
      </Panel>

      <Panel
        title="Teacher feedback"
        subtitle="What my teacher wrote about my work, newest first."
      >
        <FeedbackList feedback={myFeedback} emptyText="No feedback from your teacher yet." />
      </Panel>

      <Panel title="My mistakes by type" subtitle="Share of my mistakes and the marks each type cost.">
        {Object.entries(myProfile.byType).map(([type, row]) => (
          <BarRow
            key={type}
            label={ERROR_TYPE_LABELS[type]}
            value={row.marksLost}
            max={Math.max(...Object.values(myProfile.byType).map((r) => r.marksLost), 1)}
            display={`${row.count} mistakes · ${row.marksLost} marks · ${row.sharePct}%`}
            barClass={
              type === 'conceptual'
                ? 'bg-ultra-pink'
                : type === 'careless'
                  ? 'bg-neon-orange'
                  : type === 'time-pressure'
                    ? 'bg-teal-blue'
                    : 'bg-lilac'
            }
          />
        ))}
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-paper">Every mistake, newest test first</h3>
          {ownMistakes.length === 0 ? (
            <p className="mt-2 text-sm text-mist/85">No mistakes recorded yet.</p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm text-mist/85">
              {[...ownMistakes].reverse().map((m) => (
                <li key={m.id} className="flex flex-wrap justify-between gap-x-2 gap-y-1">
                  <span className="min-w-0 break-words">
                    {testName(m.testId)} · {m.subject} / {m.topic} · {m.detail}
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <TypeBadge type={m.type} />
                    <span className="font-mono text-xs text-paper"><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-ultra-pink" aria-hidden="true" />{m.marksLost} marks</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>
    </div>
  );
}

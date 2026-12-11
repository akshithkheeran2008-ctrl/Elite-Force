import { useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Target, TrendingDown, Users, XCircle } from 'lucide-react';
import {
  ERROR_TYPES,
  ERROR_TYPE_LABELS,
  STUDENTS,
  SUBJECTS,
  TESTS,
  studentName,
  testName
} from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { filterMistakes } from '../services/index.js';
import {
  comparePeriods,
  improvementByStudent,
  improvementByTest,
  testHalves
} from '../services/trends.js';
import AddMistakeForm from '../components/AddMistakeForm.jsx';
import { BarRow, FilterSelect, Panel, StatCard, TypeBadge } from '../components/ui.jsx';

const ALL = { value: 'all', label: 'All' };
const TEST_IDS = TESTS.map((t) => t.id);

export default function Dashboard() {
  const { mistakes, kpis, classProfile, trend, profiles, isOwnMistake, deleteMistake } = useApp();
  const [studentId, setStudentId] = useState('all');
  const [subject, setSubject] = useState('all');
  const [testId, setTestId] = useState('all');
  const [type, setType] = useState('all');
  // The mistake being edited in the form above the log (null = add mode).
  const [editing, setEditing] = useState(
    /** @type {import('../services/profile.js').ClassifiedMistake | null} */ (null)
  );
  // Id awaiting a second click to confirm deletion.
  const [confirmingDelete, setConfirmingDelete] = useState(null);
  const [listError, setListError] = useState('');

  function handleDelete(id) {
    if (confirmingDelete !== id) {
      setConfirmingDelete(id);
      return;
    }
    setConfirmingDelete(null);
    setListError('');
    try {
      const out = deleteMistake(id);
      if (out instanceof Promise) {
        out.catch((err) => {
          setListError(err instanceof Error ? err.message : 'Could not delete the mistake.');
        });
      }
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Could not delete the mistake.');
    }
  }

  const filtered = useMemo(
    () => filterMistakes(mistakes, { studentId, subject, testId, type }),
    [mistakes, studentId, subject, testId, type]
  );
  const filteredMarks = filtered.reduce((s, m) => s + m.marksLost, 0);
  const maxTypeMarks = Math.max(...Object.values(classProfile.byType).map((r) => r.marksLost), 1);
  const maxTestMarks = Math.max(...trend.map((t) => t.marksLost), 1);
  const topStudents = [...profiles].sort((a, b) => b.totalMarksLost - a.totalMarksLost).slice(0, 5);
  // Everything in the copy below is derived from the live log, so logging a
  // new mistake renames the leader / costliest test instead of contradicting it.
  const costliestTest = trend.reduce(
    (best, t) => (best === null || t.marksLost > best.marksLost ? t : best),
    /** @type {{ testId: string, count: number, marksLost: number } | null} */ (null)
  );
  const leader = topStudents[0];
  const byTest = useMemo(() => improvementByTest(mistakes, TEST_IDS), [mistakes]);
  const latestTest = byTest[byTest.length - 1];
  const previousTest = byTest[byTest.length - 2];
  const periodComparison = useMemo(
    () =>
      latestTest && previousTest
        ? comparePeriods(mistakes, [previousTest.testId], [latestTest.testId])
        : null,
    [mistakes, latestTest, previousTest]
  );
  const halves = useMemo(() => testHalves(TEST_IDS), []);
  const studentImprovement = useMemo(() => improvementByStudent(mistakes, TEST_IDS), [mistakes]);
  const improvers = studentImprovement.slice(0, 3);
  const decliners = [...studentImprovement]
    .filter((r) => r.deltaMarksLost > 0)
    .sort((a, b) => b.deltaMarksLost - a.deltaMarksLost)
    .slice(0, 3);

  /** @param {number} n */
  function signed(n) {
    return `${n > 0 ? '+' : ''}${n}`;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#211922]">Dashboard</h1>
        <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">
          {kpis.totalMistakes} recorded mistakes across {kpis.totalStudents} students,{' '}
          {SUBJECTS.length} subjects and {TESTS.length} tests. Measured from {mistakes.length}{' '}
          recorded mistakes — every number below recomputes from the mistake log, nothing is
          hardcoded.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Students"
          value={kpis.totalStudents}
          sub="Class 10 demo cohort"
          icon={Users}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Mistakes logged"
          value={kpis.totalMistakes}
          sub={`${kpis.avgMistakesPerStudent} per student on average`}
          icon={XCircle}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Marks lost"
          value={kpis.totalMarksLost}
          sub={`${kpis.avgMarksLostPerStudent} per student on average`}
          icon={TrendingDown}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Top error type"
          value={ERROR_TYPE_LABELS[kpis.topErrorType]}
          sub={`${kpis.topErrorTypeMarksLost} marks lost to it`}
          icon={AlertTriangle}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Costliest topic"
          value={kpis.topTopic}
          sub={`${kpis.topTopicMarksLost} marks lost`}
          icon={BookOpen}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Repeat topics"
          value={kpis.repeatTopicCount}
          sub="Topics seen 3+ times across the class"
          icon={Target}
          accent="text-[rgba(33,25,34,0.6)]"
        />
      </div>

      <p className="text-xs text-[rgba(33,25,34,0.6)]">
        Measured from {mistakes.length} recorded mistakes. No estimates on this page.
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Marks lost by error type"
          subtitle={`${ERROR_TYPE_LABELS[kpis.topErrorType]} errors cost the class the most marks — ${kpis.topErrorTypeMarksLost} of ${kpis.totalMarksLost} marks lost.`}
        >
          {ERROR_TYPES.map((t) => (
            <BarRow
              key={t}
              label={ERROR_TYPE_LABELS[t]}
              value={classProfile.byType[t].marksLost}
              max={maxTypeMarks}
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
          title="Marks lost per test"
          subtitle={
            costliestTest
              ? `${testName(costliestTest.testId)} is the costliest test so far — ${costliestTest.marksLost} marks lost.`
              : 'No tests recorded yet.'
          }
        >
          {trend.map((t) => (
            <BarRow
              key={t.testId}
              label={testName(t.testId)}
              value={t.marksLost}
              max={maxTestMarks}
              display={`${t.count} mistakes · ${t.marksLost} marks`}
            />
          ))}
        </Panel>
      </div>

      <Panel
        title="Most marks lost"
        subtitle={
          leader
            ? `${studentName(leader.studentId)} loses the most — ${leader.totalMarksLost} marks lost from ${leader.totalMistakes} mistakes, driven by ${ERROR_TYPE_LABELS[leader.topType].toLowerCase()} errors in ${leader.byTopic[0]?.topic ?? '—'}.`
            : 'No mistakes recorded yet.'
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                <th className="py-2">Student</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">Top error</th>
                <th className="py-2">Top topic</th>
              </tr>
            </thead>
            <tbody>
              {topStudents.map((p) => (
                <tr key={p.studentId} className="border-t border-[#EFEFEF]">
                  <td className="py-2 font-medium text-[#211922]">{studentName(p.studentId)}</td>
                  <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{p.totalMistakes}</td>
                  <td className="py-2 font-mono text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{p.totalMarksLost}</td>
                  <td className="py-2">
                    <TypeBadge type={p.topType} />
                  </td>
                  <td className="py-2 text-[rgba(33,25,34,0.6)]">
                    {p.byTopic[0]?.topic} ({p.byTopic[0]?.marksLost} marks)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Progress — previous test vs latest test"
        subtitle="Measured from recorded mistakes. A negative change means fewer marks lost, which is an improvement."
      >
        {periodComparison && latestTest && previousTest ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <p className="label">Marks lost</p>
                <p className="mt-1 font-mono text-lg text-[#211922]">
                  {periodComparison.earlier.marksLost} → {periodComparison.later.marksLost}{' '}
                  <span className="text-sm text-[rgba(33,25,34,0.6)]">
                    ({signed(periodComparison.deltaMarksLost)})
                  </span>
                </p>
                <p className="mt-1 text-xs text-[rgba(33,25,34,0.6)]">
                  {testName(previousTest.testId)} → {testName(latestTest.testId)}
                </p>
              </div>
              <div>
                <p className="label">Mistakes</p>
                <p className="mt-1 font-mono text-lg text-[#211922]">
                  {periodComparison.earlier.count} → {periodComparison.later.count}{' '}
                  <span className="text-sm text-[rgba(33,25,34,0.6)]">
                    ({signed(periodComparison.deltaCount)})
                  </span>
                </p>
                <p className="mt-1 text-xs text-[rgba(33,25,34,0.6)]">
                  {testName(previousTest.testId)} → {testName(latestTest.testId)}
                </p>
              </div>
              <div>
                <p className="label">Costliest error type</p>
                <p className="mt-1 text-sm text-[#211922]">
                  {periodComparison.earlier.topType
                    ? ERROR_TYPE_LABELS[periodComparison.earlier.topType]
                    : '—'}{' '}
                  →{' '}
                  {periodComparison.later.topType
                    ? ERROR_TYPE_LABELS[periodComparison.later.topType]
                    : '—'}
                </p>
                <p className="mt-1 text-xs text-[rgba(33,25,34,0.6)]">
                  {periodComparison.earlier.topTypeMarksLost} marks →{' '}
                  {periodComparison.later.topTypeMarksLost} marks
                </p>
              </div>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#211922]">
                Per-student improvement — first half vs second half
              </h3>
              <p className="mt-1 text-xs text-[rgba(33,25,34,0.6)]">
                First half ({halves.earlier.map(testName).join(', ')}) vs second half (
                {halves.later.map(testName).join(', ')}
                {halves.earlier.length + halves.later.length < TESTS.length
                  ? '; the middle test is in neither half'
                  : ''}
                ). Negative change = fewer marks lost in the second half.
              </p>
              {studentImprovement.length === 0 ? (
                <p className="mt-3 text-sm text-[rgba(33,25,34,0.6)]">
                  Not enough recorded tests yet to compare halves.
                </p>
              ) : (
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#211922]">
                      Top improvers
                    </p>
                    <ul className="mt-2 space-y-1 text-sm text-[rgba(33,25,34,0.6)]">
                      {improvers.map((r) => (
                        <li key={r.studentId} className="flex justify-between gap-2">
                          <span>{studentName(r.studentId)}</span>
                          <span className="font-mono text-xs">
                            {r.earlierMarksLost} → {r.laterMarksLost} marks (
                            {signed(r.deltaMarksLost)})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#B42318]">
                      Decliners
                    </p>
                    {decliners.length === 0 ? (
                      <p className="mt-2 text-sm text-[rgba(33,25,34,0.6)]">
                        No student lost more marks in the second half than in the first.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1 text-sm text-[rgba(33,25,34,0.6)]">
                        {decliners.map((r) => (
                          <li key={r.studentId} className="flex justify-between gap-2">
                            <span>{studentName(r.studentId)}</span>
                            <span className="font-mono text-xs">
                              {r.earlierMarksLost} → {r.laterMarksLost} marks (
                              {signed(r.deltaMarksLost)})
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <p className="text-sm text-[rgba(33,25,34,0.6)]">
            At least two recorded tests are needed to show progress.
          </p>
        )}
      </Panel>

      <AddMistakeForm editTarget={editing} onEditDone={() => setEditing(null)} />

      <Panel
        title="Mistake log"
        subtitle={`${filtered.length} mistakes · ${filteredMarks} marks lost in the current filter.`}
      >
        {listError ? <p className="mb-3 text-sm text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{listError}</p> : null}
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FilterSelect
            label="Student"
            value={studentId}
            onChange={setStudentId}
            options={[ALL, ...STUDENTS.map((s) => ({ value: s.id, label: s.name }))]}
          />
          <FilterSelect
            label="Subject"
            value={subject}
            onChange={setSubject}
            options={[ALL, ...SUBJECTS.map((s) => ({ value: s, label: s }))]}
          />
          <FilterSelect
            label="Test"
            value={testId}
            onChange={setTestId}
            options={[ALL, ...TESTS.map((t) => ({ value: t.id, label: t.name }))]}
          />
          <FilterSelect
            label="Error type"
            value={type}
            onChange={setType}
            options={[ALL, ...ERROR_TYPES.map((t) => ({ value: t, label: ERROR_TYPE_LABELS[t] }))]}
          />
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                <th className="py-2">ID</th>
                <th className="py-2">Student</th>
                <th className="py-2">Subject / Topic</th>
                <th className="py-2">Test</th>
                <th className="py-2">Type</th>
                <th className="py-2">Marks</th>
                <th className="py-2">What happened</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id} className="border-t border-[#EFEFEF]">
                  <td className="py-2 font-mono text-xs text-[rgba(33,25,34,0.6)]">{m.id}</td>
                  <td className="py-2 text-[#211922]">{studentName(m.studentId)}</td>
                  <td className="py-2 text-[rgba(33,25,34,0.6)]">
                    {m.subject} / {m.topic}
                  </td>
                  <td className="py-2 text-[rgba(33,25,34,0.6)]">{testName(m.testId)}</td>
                  <td className="py-2">
                    <TypeBadge type={m.type} />
                  </td>
                  <td className="py-2 font-mono text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{m.marksLost}</td>
                  <td className="py-2 text-[rgba(33,25,34,0.6)]">{m.detail}</td>
                  <td className="py-2">
                    {isOwnMistake(m.id) ? (
                      <span className="flex gap-2">
                        <button
                          type="button"
                          className="btn btn-cyan"
                          style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                          onClick={() => setEditing(m)}
                        >
                          Edit
                        </button>
                        {confirmingDelete === m.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-block"
                              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                              onClick={() => handleDelete(m.id)}
                            >
                              Confirm?
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                              onClick={() => setConfirmingDelete(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-block"
                            style={{ padding: '4px 10px', fontSize: '0.75rem' }}
                            onClick={() => handleDelete(m.id)}
                          >
                            Delete
                          </button>
                        )}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-[rgba(33,25,34,0.6)]">
              No mistakes match this filter.
            </p>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

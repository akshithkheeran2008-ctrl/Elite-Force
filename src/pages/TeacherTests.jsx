/**
 * @file Teacher — Tests & Assignments.
 *
 * Create tests (name, date, total marks, validated) and assign a test
 * to students with a due date. Assignments are stored in the
 * `assignments` table (migration 004) in connected mode and kept in
 * AppContext in demo mode, so other pages see them too. Guarded by
 * TeacherGate (teacherRoutes.js).
 */
import { useMemo, useState } from 'react';
import { CalendarClock, ClipboardList, FilePlus2 } from 'lucide-react';
import { testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { Panel, StatCard } from '../components/ui.jsx';

const INPUT = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-[#211922] outline-none';
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]';

export default function TeacherTestsPage() {
  // Tests and assignments live in AppContext: a test or assignment
  // created here is visible on every page in this session. Nothing
  // here copies them into page-local state.
  const { students, tests, assignments, connected, addTeacherTest, addTeacherAssignment } =
    useApp();
  const { user } = useAuth();
  const teacherId = user?.id ?? '';
  const [testNameInput, setTestNameInput] = useState('');
  const [testDate, setTestDate] = useState('');
  const [testTotal, setTestTotal] = useState('240');
  const [testError, setTestError] = useState('');
  const [testNotice, setTestNotice] = useState('');
  const [assignTestId, setAssignTestId] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => /** @type {Set<string>} */ (new Set()));
  const [assignError, setAssignError] = useState('');
  const [assignNotice, setAssignNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const allTests = tests;
  const allAssignments = assignments;

  function testLabel(id) {
    return allTests.find((t) => t.id === id)?.name ?? testName(id);
  }

  function studentNames(ids) {
    return ids.map((id) => students.find((s) => s.id === id)?.name ?? id);
  }

  function toggleStudent(id) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submitTest(e) {
    e.preventDefault();
    setTestError('');
    setTestNotice('');
    setBusy(true);
    try {
      // Validates, then appends to the context test list in demo mode
      // or persists first in connected mode. Only a real promise is
      // awaited — the demo return is sync, so the notice below must
      // run synchronously (an unconditional await would defer it past
      // the submit event).
      const out = addTeacherTest(testNameInput, testDate, testTotal);
      if (out instanceof Promise) await out;
      setTestNameInput('');
      setTestDate('');
      setTestTotal('240');
      setTestNotice('Test created.');
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Could not create the test.');
    } finally {
      setBusy(false);
    }
  }

  async function submitAssignment(e) {
    e.preventDefault();
    setAssignError('');
    setAssignNotice('');
    setBusy(true);
    try {
      // Validates against the context test/student lists, then appends
      // to the context assignments in demo mode or persists first in
      // connected mode. Only a real promise is awaited (see submitTest).
      const out = addTeacherAssignment(
        {
          testId: assignTestId,
          dueDate,
          studentIds: [...selectedIds]
        },
        teacherId
      );
      if (out instanceof Promise) await out;
      setAssignTestId('');
      setDueDate('');
      setSelectedIds(new Set());
      setAssignNotice('Assignment created.');
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : 'Could not create the assignment.');
    } finally {
      setBusy(false);
    }
  }

  const assignedStudentCount = useMemo(
    () => new Set(allAssignments.flatMap((a) => a.studentIds)).size,
    [allAssignments]
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#211922]">Tests &amp; Assignments</h1>
        <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">
          {connected
            ? 'Tests and assignments are saved to Supabase. Only you can see them.'
            : 'Demo mode — tests and assignments you create here are visible on every page in this session, until you refresh.'}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Tests" value={allTests.length} icon={FilePlus2} accent="text-[rgba(33,25,34,0.6)]" />
        <StatCard label="Assignments" value={allAssignments.length} icon={ClipboardList} accent="text-[rgba(33,25,34,0.6)]" />
        <StatCard
          label="Students assigned"
          value={assignedStudentCount}
          icon={CalendarClock}
          accent="text-[rgba(33,25,34,0.6)]"
          sub="Across all assignments"
        />
      </div>

      <Panel title="Create a test" subtitle="Name, date and total marks — all validated.">
        <form onSubmit={submitTest} className="flex flex-wrap items-end gap-3">
          <label className={`${LABEL} min-w-48 flex-1`}>
            Test name
            <input
              className={INPUT}
              aria-label="Test name"
              value={testNameInput}
              onChange={(e) => setTestNameInput(e.target.value)}
              placeholder="e.g. Unit Test 4"
            />
          </label>
          <label className={`${LABEL} w-40`}>
            Date
            <input
              className={INPUT}
              aria-label="Test date"
              type="date"
              value={testDate}
              onChange={(e) => setTestDate(e.target.value)}
            />
          </label>
          <label className={`${LABEL} w-32`}>
            Total marks
            <input
              className={INPUT}
              aria-label="Total marks"
              type="number"
              min="1"
              max="1000"
              value={testTotal}
              onChange={(e) => setTestTotal(e.target.value)}
            />
          </label>
          <button type="submit" className="btn btn-cyan" disabled={busy}>
            Create test
          </button>
        </form>
        {testError ? <p className="mt-3 text-sm text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{testError}</p> : null}
        {testNotice ? <p className="mt-3 text-sm text-[#211922]">{testNotice}</p> : null}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                <th className="py-2">Test</th>
                <th className="py-2">Date</th>
                <th className="py-2">Total marks</th>
              </tr>
            </thead>
            <tbody>
              {allTests.map((t) => (
                <tr key={t.id} className="border-t border-[#EFEFEF]">
                  <td className="py-2 font-medium text-[#211922]">{t.name}</td>
                  <td className="py-2 text-[rgba(33,25,34,0.6)]">{t.date || '—'}</td>
                  <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{t.totalMarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Create an assignment"
        subtitle="Pick a test, a due date, and the students it goes to."
      >
        <form onSubmit={submitAssignment} className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className={`${LABEL} min-w-48 flex-1`}>
              Test
              <select
                className={INPUT}
                aria-label="Assigned test"
                value={assignTestId}
                onChange={(e) => setAssignTestId(e.target.value)}
              >
                <option value="" className="bg-white">
                  Choose a test…
                </option>
                {allTests.map((t) => (
                  <option key={t.id} value={t.id} className="bg-white">
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={`${LABEL} w-40`}>
              Due date
              <input
                className={INPUT}
                aria-label="Due date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </label>
          </div>
          <fieldset>
            <legend className="text-xs font-medium text-[rgba(33,25,34,0.6)]">Assigned students</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {students.map((s) => (
                <label
                  key={s.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${
                    selectedIds.has(s.id)
                      ? 'bg-[#7C3AED]/10 text-[#7C3AED] ring-[#7C3AED]/40'
                      : 'bg-[#EFEFEF] text-[rgba(33,25,34,0.6)] ring-[#EFEFEF]'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Assign to ${s.name}`}
                    checked={selectedIds.has(s.id)}
                    onChange={() => toggleStudent(s.id)}
                  />
                  {s.name}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit" className="btn btn-cyan" disabled={busy}>
            Create assignment
          </button>
        </form>
        {assignError ? <p className="mt-3 text-sm text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{assignError}</p> : null}
        {assignNotice ? <p className="mt-3 text-sm text-[#211922]">{assignNotice}</p> : null}
        {allAssignments.length === 0 ? (
          <p className="mt-4 text-sm text-[rgba(33,25,34,0.6)]">No assignments yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                  <th className="py-2">Test</th>
                  <th className="py-2">Due</th>
                  <th className="py-2">Students</th>
                </tr>
              </thead>
              <tbody>
                {allAssignments.map((a) => (
                  <tr key={a.id} className="border-t border-[#EFEFEF]">
                    <td className="py-2 font-medium text-[#211922]">{testLabel(a.testId)}</td>
                    <td className="py-2 text-[rgba(33,25,34,0.6)]">{a.dueDate || '—'}</td>
                    <td className="py-2 text-[rgba(33,25,34,0.6)]">
                      {studentNames(a.studentIds).join(', ')} ({a.studentIds.length})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

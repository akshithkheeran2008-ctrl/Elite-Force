/**
 * @file Teacher dashboard.
 *
 * Assigned students only (useApp().assignedStudentIds; demo mode is
 * all 8 students). Every number comes from the live mistake log via
 * the per-student profiles and the class profile — nothing is
 * hand-typed. The feedback composer writes through addFeedback, so
 * the new row appears on the student's and parent's dashboards.
 */
import { useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, MessageSquare, Users } from 'lucide-react';
import { ERROR_TYPE_LABELS, studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { BarRow, FilterSelect, Panel, StatCard, TypeBadge } from '../components/ui.jsx';
import { sortFeedbackNewest } from './roleDashboardShared.jsx';

const DEMO_LABEL = 'Demo — simulated data only';
const FEEDBACK_MAX = 500;

export default function TeacherDashboard() {
  const {
    mistakes,
    students,
    profiles,
    classProfile,
    connected,
    assignedStudentIds,
    feedback: feedbackAll = [],
    addFeedback
  } = useApp();
  const { profile, user } = useAuth();

  const assignedIds = useMemo(
    () => assignedStudentIds ?? students.map((s) => s.id),
    [assignedStudentIds, students]
  );
  const assignedStudents = useMemo(
    () => students.filter((s) => assignedIds.includes(s.id)),
    [students, assignedIds]
  );
  const rows = useMemo(
    () =>
      assignedStudents.map((s) => ({
        student: s,
        profile: profiles.find((p) => p.studentId === s.id) ?? null
      })),
    [assignedStudents, profiles]
  );
  const weakStudents = useMemo(
    () =>
      [...rows]
        .filter((r) => r.profile)
        .sort((a, b) => (b.profile?.totalMarksLost ?? 0) - (a.profile?.totalMarksLost ?? 0))
        .slice(0, 3),
    [rows]
  );
  const totalAssignedMistakes = rows.reduce((s, r) => s + (r.profile?.totalMistakes ?? 0), 0);
  const totalAssignedMarks = rows.reduce((s, r) => s + (r.profile?.totalMarksLost ?? 0), 0);

  // Feedback composer: assigned students only.
  const [feedbackStudentId, setFeedbackStudentId] = useState('');
  const [feedbackBody, setFeedbackBody] = useState('');
  const [feedbackStatus, setFeedbackStatus] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const composerStudentId = feedbackStudentId || assignedStudents[0]?.id || '';
  const myFeedback = useMemo(() => {
    const mine = feedbackAll.filter(
      (f) => !f.teacherId || f.teacherId === profile?.id || f.teacherId === user?.id
    );
    return sortFeedbackNewest(mine).slice(0, 5);
  }, [feedbackAll, profile, user]);

  /** Submit the composer: validated locally, then through addFeedback. */
  async function submitFeedback(e) {
    e.preventDefault();
    setFeedbackStatus('');
    setFeedbackError('');
    const body = feedbackBody.trim();
    if (!composerStudentId) {
      setFeedbackError('Pick a student first.');
      return;
    }
    if (!body) {
      setFeedbackError('Write the feedback before sending it.');
      return;
    }
    if (body.length > FEEDBACK_MAX) {
      setFeedbackError(`Feedback is ${body.length} characters — the limit is ${FEEDBACK_MAX}.`);
      return;
    }
    if (typeof addFeedback !== 'function') {
      setFeedbackError(
        'Teacher feedback is not available yet in this build — the feedback service has not landed.'
      );
      return;
    }
    try {
      const out = addFeedback(composerStudentId, body);
      if (out instanceof Promise) await out;
      setFeedbackBody('');
      setFeedbackStatus(`Feedback sent to ${studentName(composerStudentId)}.`);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Could not send the feedback.');
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#211922]">Teacher Dashboard</h1>
        <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">
          {DEMO_LABEL} · {assignedStudents.length} assigned students · {totalAssignedMistakes}{' '}
          mistakes · {totalAssignedMarks} marks lost across them.
          {!connected
            ? ' Demo class — all 8 students are assigned to the demo teacher.'
            : ''}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Assigned students"
          value={assignedStudents.length}
          sub={connected ? 'Your assigned class' : 'Demo class — all 8 students'}
          icon={Users}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Mistakes (assigned)"
          value={totalAssignedMistakes}
          sub={`${mistakes.length} mistakes in the whole log`}
          icon={AlertTriangle}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Marks lost (assigned)"
          value={totalAssignedMarks}
          sub={`Top error type: ${ERROR_TYPE_LABELS[classProfile.topType]}`}
          icon={BookOpen}
          accent="text-[rgba(33,25,34,0.6)]"
        />
      </div>

      <Panel
        title="Assigned students"
        subtitle="Mistakes, marks lost, top error type and weakest topic — from the live mistake log."
      >
        {rows.length === 0 ? (
          <p className="text-sm text-[rgba(33,25,34,0.6)]">No students are assigned to you yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                  <th className="py-2">Student</th>
                  <th className="py-2">Grade</th>
                  <th className="py-2">Mistakes</th>
                  <th className="py-2">Marks lost</th>
                  <th className="py-2">Top error</th>
                  <th className="py-2">Weakest topic</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ student, profile: p }) => (
                  <tr key={student.id} className="border-t border-[#EFEFEF]">
                    <td className="py-2 font-medium text-[#211922]">{student.name}</td>
                    <td className="py-2 text-[rgba(33,25,34,0.6)]">{student.grade}</td>
                    <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{p?.totalMistakes ?? 0}</td>
                    <td className="py-2 font-mono text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{p?.totalMarksLost ?? 0}</td>
                    <td className="py-2">
                      {p ? <TypeBadge type={p.topType} /> : '—'}
                    </td>
                    <td className="py-2 text-[rgba(33,25,34,0.6)]">
                      {p?.byTopic[0]
                        ? `${p.byTopic[0].topic} (${p.byTopic[0].marksLost} marks)`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Students who need attention"
          subtitle="The 3 assigned students with the most marks lost."
        >
          {weakStudents.length === 0 ? (
            <p className="text-sm text-[rgba(33,25,34,0.6)]">No mistakes recorded yet.</p>
          ) : (
            <ul className="space-y-2 text-sm text-[rgba(33,25,34,0.6)]">
              {weakStudents.map(({ student, profile: p }) => (
                <li key={student.id} className="flex justify-between gap-2">
                  <span className="font-medium text-[#211922]">{student.name}</span>
                  <span className="font-mono text-xs">
                    {p?.totalMistakes ?? 0} mistakes ·{' '}
                    <span className="text-[#211922]"><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-[#B42318]" aria-hidden="true" />{p?.totalMarksLost ?? 0} marks lost</span> · top
                    error {p ? ERROR_TYPE_LABELS[p.topType] : '—'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel
          title="Common mistakes (class)"
          subtitle="What the whole class keeps getting wrong."
        >
          <p className="text-sm text-[rgba(33,25,34,0.6)]">
            Top error type:{' '}
            <span className="font-semibold text-[#211922]">
              {ERROR_TYPE_LABELS[classProfile.topType]}
            </span>{' '}
            — {classProfile.topTypeMarksLost} marks lost.
          </p>
          {classProfile.repeatTopics.length === 0 ? (
            <p className="mt-2 text-sm text-[rgba(33,25,34,0.6)]">No topic repeated 3+ times yet.</p>
          ) : (
            <div className="mt-3">
              {classProfile.repeatTopics.slice(0, 5).map((row) => (
                <BarRow
                  key={`${row.subject}-${row.topic}`}
                  label={`${row.topic} (${row.subject})`}
                  value={row.marksLost}
                  max={Math.max(...classProfile.repeatTopics.map((r) => r.marksLost), 1)}
                  display={`×${row.count} · ${row.marksLost} marks`}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Write feedback"
          subtitle="Pick an assigned student, write up to 500 characters. It appears on the student's and their parent's dashboards."
        >
          <form onSubmit={submitFeedback} className="space-y-3">
            <FilterSelect
              label="Student"
              value={composerStudentId}
              onChange={setFeedbackStudentId}
              options={assignedStudents.map((s) => ({ value: s.id, label: s.name }))}
            />
            <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
              Feedback
              <textarea
                value={feedbackBody}
                onChange={(e) => setFeedbackBody(e.target.value)}
                maxLength={FEEDBACK_MAX + 50}
                rows={4}
                placeholder="What should this student focus on next, and why?"
                className="glass-input rounded-lg px-3 py-2 text-sm text-[#211922] outline-none"
              />
            </label>
            <p className="text-xs text-[rgba(33,25,34,0.6)]">
              {feedbackBody.length} / {FEEDBACK_MAX} characters
            </p>
            {feedbackError ? (
              <p role="alert" className="text-sm text-[#211922]">
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />
                {feedbackError}
              </p>
            ) : null}
            {feedbackStatus ? (
              <p role="status" className="text-sm text-[#211922]">
                {feedbackStatus}
              </p>
            ) : null}
            <button type="submit" className="btn btn-cyan">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              Send feedback
            </button>
          </form>
        </Panel>
        <Panel title="Recent feedback you wrote" subtitle="Newest first.">
          {myFeedback.length === 0 ? (
            <p className="text-sm text-[rgba(33,25,34,0.6)]">
              No feedback written yet — use the composer to send your first note.
            </p>
          ) : (
            <ul className="space-y-3">
              {myFeedback.map((f) => (
                <li key={f.id} className="rounded-xl border border-[#EFEFEF] bg-[#EFEFEF] p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-sm font-semibold text-[#211922]">
                      To {studentName(f.studentId)}
                    </p>
                    <p className="font-mono text-xs text-[rgba(33,25,34,0.6)]">
                      {f.createdAt ? new Date(f.createdAt).toLocaleDateString() : '—'}
                    </p>
                  </div>
                  <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">{f.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Quick links" subtitle="Teacher tools and the class overview.">
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { href: '#/class', label: 'Class Overview' },
            { href: '#/teacher-students', label: 'My Students' },
            { href: '#/teacher-tests', label: 'Tests & Assignments' },
            { href: '#/teacher-analytics', label: 'Class Analytics' },
            { href: '#/teacher-report', label: 'Student Report' }
          ].map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="block rounded-lg bg-[#EFEFEF] px-3 py-2.5 text-sm font-medium text-[#211922] ring-1 ring-[#EFEFEF] hover:bg-[#EFEFEF] hover:text-[#E60023]"
              >
                {link.label} →
              </a>
            </li>
          ))}
        </ul>
      </Panel>
    </div>
  );
}

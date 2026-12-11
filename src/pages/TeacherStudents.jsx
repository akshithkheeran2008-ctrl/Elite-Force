/**
 * @file Teacher — My Students.
 *
 * Lists the teacher's own students (the seeded class in demo mode,
 * the teacher's Supabase rows in connected mode), adds a student
 * (name + grade, validated) and removes one the teacher owns, with a
 * confirm step that says the student's logged mistakes go too.
 * Guarded by TeacherGate (see teacherRoutes.js): students never see it.
 */
import { useMemo, useState } from 'react';
import { Trash2, UserPlus, Users } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { Panel, StatCard } from '../components/ui.jsx';
import { listOwnStudents } from '../services/teacher.js';

const INPUT = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-[#211922] outline-none';
const LABEL = 'flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]';

export default function TeacherStudentsPage() {
  // The roster lives in AppContext: a student added here is visible on
  // every page (Dashboard, Compare, teacher pages) in this session.
  // Nothing here copies the roster into page-local state.
  const { students, mistakes, profiles, connected, addTeacherStudent, removeTeacherStudent } =
    useApp();
  const { user } = useAuth();
  const teacherId = user?.id ?? '';
  const [name, setName] = useState('');
  const [grade, setGrade] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmId, setConfirmId] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);

  const roster = useMemo(() => listOwnStudents(students, teacherId), [students, teacherId]);

  const profileById = useMemo(() => new Map(profiles.map((p) => [p.studentId, p])), [profiles]);

  const totalMarksLost = useMemo(() => mistakes.reduce((s, m) => s + m.marksLost, 0), [mistakes]);

  async function submitAdd(e) {
    e.preventDefault();
    setFormError('');
    setNotice('');
    setBusy(true);
    try {
      // Validates, then appends to the context roster in demo mode or
      // persists first in connected mode. Only a real promise is
      // awaited — the demo return is sync, so the notice below must
      // run synchronously (an unconditional await would defer it past
      // the submit event).
      const out = addTeacherStudent(name, grade);
      if (out instanceof Promise) await out;
      setName('');
      setGrade('');
      setNotice('Student added.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add the student.');
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove(student) {
    setFormError('');
    setNotice('');
    setBusy(true);
    try {
      // Removes the student from the context roster (and their logged
      // mistakes from the log) in demo mode, or deletes the row in
      // connected mode. Only a real promise is awaited (see submitAdd).
      const out = removeTeacherStudent(student.id);
      if (out instanceof Promise) await out;
      setConfirmId(null);
      setNotice(`${student.name} removed.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not remove the student.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#211922]">My Students</h1>
        <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">
          {connected
            ? 'Your students, saved to Supabase. Only you can see and manage them.'
            : 'Demo mode — the seeded class. Students you add here are visible on every page in this session, until you refresh.'}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Students" value={roster.length} icon={Users} accent="text-[rgba(33,25,34,0.6)]" />
        <StatCard label="Mistakes logged" value={mistakes.length} />
        <StatCard label="Marks lost" value={totalMarksLost} accent="text-[rgba(33,25,34,0.6)]" />
      </div>

      <Panel title="Add a student" subtitle="Name and grade — both are required.">
        <form onSubmit={submitAdd} className="flex flex-wrap items-end gap-3">
          <label className={`${LABEL} min-w-48 flex-1`}>
            Student name
            <input
              className={INPUT}
              aria-label="Student name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Priya Nair"
            />
          </label>
          <label className={`${LABEL} w-40`}>
            Grade
            <input
              className={INPUT}
              aria-label="Grade"
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              placeholder="e.g. Class 10-A"
            />
          </label>
          <button type="submit" className="btn btn-cyan" disabled={busy}>
            <UserPlus className="h-4 w-4" aria-hidden="true" /> Add student
          </button>
        </form>
        {formError ? <p className="mt-3 text-sm text-[#211922]"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#B42318]" aria-hidden="true" />{formError}</p> : null}
        {notice ? <p className="mt-3 text-sm text-[#211922]">{notice}</p> : null}
      </Panel>

      <Panel
        title="Your class"
        subtitle="Remove asks first — a removed student's logged mistakes go too."
      >
        {roster.length === 0 ? (
          <p className="text-sm text-[rgba(33,25,34,0.6)]">No students yet. Add one above.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                  <th className="py-2">Student</th>
                  <th className="py-2">Grade</th>
                  <th className="py-2">Mistakes</th>
                  <th className="py-2">Marks lost</th>
                  <th className="py-2">Remove</th>
                </tr>
              </thead>
              <tbody>
                {roster.map((s) => {
                  const profile = profileById.get(s.id);
                  const count = profile?.totalMistakes ?? 0;
                  const lost = profile?.totalMarksLost ?? 0;
                  return (
                    <tr key={s.id} className="border-t border-[#EFEFEF]">
                      <td className="py-2 font-medium text-[#211922]">{s.name}</td>
                      <td className="py-2 text-[rgba(33,25,34,0.6)]">{s.grade}</td>
                      <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{count}</td>
                      <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{lost}</td>
                      <td className="py-2">
                        {confirmId === s.id ? (
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-xs text-[#211922]">
                              <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-[#B42318]" aria-hidden="true" />
                              Remove {s.name}? {count} logged mistake(s) will also be removed.
                            </span>
                            <button
                              type="button"
                              className="btn btn-block"
                              disabled={busy}
                              onClick={() => confirmRemove(s)}
                            >
                              Yes, remove
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline"
                              disabled={busy}
                              onClick={() => setConfirmId(null)}
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={busy}
                            onClick={() => setConfirmId(s.id)}
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { SUBJECTS, TOPICS } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { scopedStudentId } from '../services/access.js';
import { Panel, TypeBadge } from './ui.jsx';

/**
 * Blank form for a roster: the first student and the latest test are
 * preselected. In demo mode the context roster is the seeded one, so
 * this is exactly the old S01 / T5 default; in connected mode it is
 * the real roster loaded into context — never the seeded names.
 * @param {{ id: string }[]} students
 * @param {{ id: string }[]} tests
 */
function emptyForm(students, tests) {
  return {
    studentId: students[0]?.id ?? '',
    subject: 'Mathematics',
    topic: 'Algebra',
    testId: tests[tests.length - 1]?.id ?? '',
    question: 'Q1',
    marksLost: 2,
    timeTakenSec: 120,
    rushed: false,
    misread: false,
    knewConcept: true,
    slip: true,
    detail: ''
  };
}

/**
 * @typedef {Object} AddResult
 * @property {import('../services/profile.js').ClassifiedMistake} mistake
 * @property {{ type: string, reasons: string[], confidence: string }} verdict
 * @property {boolean} edited true when the result came from an edit
 */

/**
 * Log a mistake, or edit one already logged.
 *
 * In edit mode (`editTarget` set) the form is prefilled from the mistake,
 * the submit button becomes "Save changes", and saving reclassifies the
 * row with the engine. Subjects and topics can be the user's own: the
 * "+ New subject" / "+ New topic" affordances add them inline (validated
 * in the store — trimmed, 2–40 characters, no duplicates) and the new
 * value is selected straight away.
 * @param {{ editTarget?: import('../services/profile.js').ClassifiedMistake | null, onEditDone?: (() => void) | null }} props
 */
export default function AddMistakeForm({ editTarget = null, onEditDone = null }) {
  const {
    addMistake,
    editMistake,
    customSubjects,
    customTopics,
    addCustomSubject,
    addCustomTopic,
    students,
    tests,
    connected,
    loading
  } = useApp();
  // The signed-in profile, read defensively like AppContext does:
  // standalone renders (unit tests) have no AuthProvider and behave
  // as the unscoped teacher-style form. Students and parents are
  // locked to their own / their child's id when one is linked.
  /** @type {import('../services/auth.js').Profile | null} */
  let profile = null;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    profile = useAuth().profile;
  } catch {
    profile = null;
  }
  const lockedStudentId = scopedStudentId(profile);
  // While connected records load, context still holds the seeded
  // roster — offering it would present demo names as real students,
  // so the pickers stay empty (loading state) until the real roster
  // arrives. An empty real roster is an honest empty state, never a
  // silent fall-back to the seed.
  const rosterLoading = Boolean(connected && loading);
  const pickerStudents = rosterLoading
    ? []
    : lockedStudentId
      ? students.filter((s) => s.id === lockedStudentId)
      : students;
  const pickerTests = rosterLoading ? [] : tests;
  const rosterEmpty = !rosterLoading && (pickerStudents.length === 0 || pickerTests.length === 0);
  const [form, setForm] = useState(() => emptyForm(students, tests));
  const [result, setResult] = useState(/** @type {AddResult | null} */ (null));
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showSubjectInput, setShowSubjectInput] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [subjectError, setSubjectError] = useState('');
  const [showTopicInput, setShowTopicInput] = useState(false);
  const [newTopic, setNewTopic] = useState('');
  const [topicError, setTopicError] = useState('');

  useEffect(() => {
    if (!editTarget) return;
    setForm({
      studentId: editTarget.studentId,
      subject: editTarget.subject,
      topic: editTarget.topic,
      testId: editTarget.testId,
      question: editTarget.question,
      marksLost: editTarget.marksLost,
      timeTakenSec: editTarget.timeTakenSec,
      rushed: editTarget.rushed,
      misread: editTarget.misread,
      knewConcept: editTarget.knewConcept,
      slip: editTarget.slip,
      detail: editTarget.detail
    });
    setResult(null);
    setFormError('');
  }, [editTarget]);

  // Keep the selections inside the real roster: when connected
  // records finish loading (or a student/test is added or removed, or
  // a student/parent is locked to their own id), a selection that is
  // no longer offered moves to the first student / latest test.
  const pickerStudentIds = pickerStudents.map((s) => s.id).join(',');
  const pickerTestIds = pickerTests.map((t) => t.id).join(',');
  useEffect(() => {
    if (editTarget || rosterLoading) return;
    setForm((f) => {
      const studentId = pickerStudents.some((s) => s.id === f.studentId)
        ? f.studentId
        : (pickerStudents[0]?.id ?? '');
      const testId = pickerTests.some((t) => t.id === f.testId)
        ? f.testId
        : (pickerTests[pickerTests.length - 1]?.id ?? '');
      return studentId === f.studentId && testId === f.testId ? f : { ...f, studentId, testId };
    });
    // pickerStudents/pickerTests are captured via their id keys above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickerStudentIds, pickerTestIds, editTarget, rosterLoading]);

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  /** Topics available for the selected subject: seeded + the user's own. */
  const topics = [...(TOPICS[form.subject] ?? []), ...(customTopics[form.subject] ?? [])];
  const subjects = [...SUBJECTS, ...customSubjects];

  function changeSubject(subject) {
    const nextTopics = [...(TOPICS[subject] ?? []), ...(customTopics[subject] ?? [])];
    setForm((f) => ({ ...f, subject, topic: nextTopics[0] ?? '' }));
  }

  function submit(e) {
    e.preventDefault();
    setFormError('');
    setResult(null);
    if (rosterLoading || rosterEmpty) {
      setFormError(
        rosterLoading
          ? 'Still loading students and tests — try again in a moment.'
          : 'No students/tests yet — ask your teacher/admin to add records.'
      );
      return;
    }
    const test = pickerTests.find((t) => t.id === form.testId);
    let out;
    try {
      // Demo mode returns the result synchronously; connected mode returns
      // a promise that resolves only after the row is saved in Supabase.
      const payload = { ...form, date: test ? test.date : '2026-11-30' };
      out = editTarget ? editMistake(editTarget.id, payload) : addMistake(payload);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not log the mistake.');
      return;
    }
    const editing = Boolean(editTarget);
    if (out && typeof out.then === 'function') {
      setSaving(true);
      out
        .then((resolved) => {
          setResult({ ...resolved, edited: editing });
          setForm(emptyForm(pickerStudents, pickerTests));
          if (editing && onEditDone) onEditDone();
        })
        .catch((err) => {
          // The save failed, so nothing was changed — no fake success.
          setFormError(err instanceof Error ? err.message : 'Could not save the mistake.');
        })
        .finally(() => setSaving(false));
      return;
    }
    setResult({ ...out, edited: editing });
    setForm(emptyForm(pickerStudents, pickerTests));
    if (editing && onEditDone) onEditDone();
  }

  function cancelEdit() {
    setForm(emptyForm(pickerStudents, pickerTests));
    setResult(null);
    setFormError('');
    if (onEditDone) onEditDone();
  }

  /** Run a taxonomy add (sync in demo, promise when connected). */
  function runTaxonomyAdd(out, onOk, onErr) {
    if (out && typeof out.then === 'function') {
      out.then(onOk).catch(onErr);
      return;
    }
    onOk(out);
  }

  function submitNewSubject() {
    setSubjectError('');
    try {
      runTaxonomyAdd(
        addCustomSubject(newSubject),
        (clean) => {
          changeSubject(clean);
          setNewSubject('');
          setShowSubjectInput(false);
        },
        (err) => {
          setSubjectError(err instanceof Error ? err.message : 'Could not add the subject.');
        }
      );
    } catch (err) {
      setSubjectError(err instanceof Error ? err.message : 'Could not add the subject.');
    }
  }

  function submitNewTopic() {
    setTopicError('');
    try {
      runTaxonomyAdd(
        addCustomTopic(form.subject, newTopic),
        (clean) => {
          set('topic', clean);
          setNewTopic('');
          setShowTopicInput(false);
        },
        (err) => {
          setTopicError(err instanceof Error ? err.message : 'Could not add the topic.');
        }
      );
    } catch (err) {
      setTopicError(err instanceof Error ? err.message : 'Could not add the topic.');
    }
  }

  const input = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-paper outline-none';
  const check = 'flex items-center gap-2 text-sm text-mist/85';

  return (
    <Panel
      title={editTarget ? `Edit mistake ${editTarget.id}` : 'Log a mistake'}
      subtitle={
        editTarget
          ? 'Change the details below — saving reclassifies the mistake with the engine and writes a new audit entry.'
          : "Classify it with the engine, update the student's profile, and write it to the audit trail — all in one step."
      }
    >
      {rosterLoading ? (
        <p className="mb-3 rounded-lg bg-mist/10 px-3 py-2 text-sm text-mist/85">
          Loading students and tests…
        </p>
      ) : rosterEmpty ? (
        <p className="mb-3 rounded-lg bg-mist/10 px-3 py-2 text-sm text-mist/85">
          No students/tests yet — ask your teacher/admin to add records
          {pickerStudents.length === 0 && pickerTests.length > 0
            ? ' (no students on the roster yet).'
            : pickerTests.length === 0 && pickerStudents.length > 0
              ? ' (no tests recorded yet).'
              : '.'}
        </p>
      ) : null}
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
          Student
          <select
            className={input}
            value={form.studentId}
            onChange={(e) => set('studentId', e.target.value)}
            disabled={rosterLoading || pickerStudents.length === 0 || Boolean(lockedStudentId)}
          >
            {pickerStudents.length === 0 ? (
              <option value="" className="bg-prussian-deep text-paper">
                {rosterLoading ? 'Loading…' : 'No students yet'}
              </option>
            ) : (
              pickerStudents.map((s) => (
                <option key={s.id} value={s.id} className="bg-prussian-deep text-paper">
                  {s.name}
                </option>
              ))
            )}
          </select>
        </label>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
            Subject
            <select
              className={input}
              value={form.subject}
              onChange={(e) => changeSubject(e.target.value)}
            >
              {subjects.map((s) => (
                <option key={s} value={s} className="bg-prussian-deep text-paper">
                  {s}
                </option>
              ))}
            </select>
          </label>
          {showSubjectInput ? (
            <div className="flex flex-col gap-1">
              <input
                className={input}
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitNewSubject();
                }}
                placeholder="Subject name (2–40 characters)"
                aria-label="New subject name"
              />
              {subjectError ? <p className="text-xs text-ultra-pink-soft">{subjectError}</p> : null}
              <span className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-cyan px-2 py-1 text-xs"
                  onClick={submitNewSubject}
                >
                  Add subject
                </button>
                <button
                  type="button"
                  className="btn btn-outline px-2 py-1 text-xs"
                  onClick={() => {
                    setShowSubjectInput(false);
                    setNewSubject('');
                    setSubjectError('');
                  }}
                >
                  Cancel
                </button>
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="self-start text-xs font-medium text-neon-orange-soft hover:brightness-125"
              onClick={() => setShowSubjectInput(true)}
            >
              + New subject
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
            Topic
            <select
              className={input}
              value={form.topic}
              onChange={(e) => set('topic', e.target.value)}
              disabled={topics.length === 0}
            >
              {topics.length === 0 ? (
                <option value="" className="bg-prussian-deep text-paper">
                  Add a topic first
                </option>
              ) : (
                topics.map((t) => (
                  <option key={t} value={t} className="bg-prussian-deep text-paper">
                    {t}
                  </option>
                ))
              )}
            </select>
          </label>
          {showTopicInput ? (
            <div className="flex flex-col gap-1">
              <input
                className={input}
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitNewTopic();
                }}
                placeholder="Topic name (2–40 characters)"
                aria-label="New topic name"
              />
              {topicError ? <p className="text-xs text-ultra-pink-soft">{topicError}</p> : null}
              <span className="flex gap-2">
                <button
                  type="button"
                  className="btn btn-cyan px-2 py-1 text-xs"
                  onClick={submitNewTopic}
                >
                  Add topic
                </button>
                <button
                  type="button"
                  className="btn btn-outline px-2 py-1 text-xs"
                  onClick={() => {
                    setShowTopicInput(false);
                    setNewTopic('');
                    setTopicError('');
                  }}
                >
                  Cancel
                </button>
              </span>
            </div>
          ) : (
            <button
              type="button"
              className="self-start text-xs font-medium text-neon-orange-soft hover:brightness-125"
              onClick={() => setShowTopicInput(true)}
            >
              + New topic
            </button>
          )}
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
          Test
          <select
            className={input}
            value={form.testId}
            onChange={(e) => set('testId', e.target.value)}
            disabled={rosterLoading || pickerTests.length === 0}
          >
            {pickerTests.length === 0 ? (
              <option value="" className="bg-prussian-deep text-paper">
                {rosterLoading ? 'Loading…' : 'No tests yet'}
              </option>
            ) : (
              pickerTests.map((t) => (
                <option key={t.id} value={t.id} className="bg-prussian-deep text-paper">
                  {t.name}
                </option>
              ))
            )}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
          Question
          <input
            className={input}
            value={form.question}
            onChange={(e) => set('question', e.target.value)}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
          Marks lost
          <input
            className={input}
            type="number"
            min="1"
            max="10"
            value={form.marksLost}
            onChange={(e) => set('marksLost', Number(e.target.value))}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
          Time taken (seconds)
          <input
            className={input}
            type="number"
            min="5"
            max="180"
            value={form.timeTakenSec}
            onChange={(e) => set('timeTakenSec', Number(e.target.value))}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85 sm:col-span-2">
          What happened? (optional note)
          <input
            className={input}
            value={form.detail}
            onChange={(e) => set('detail', e.target.value)}
            placeholder="e.g. Dropped a minus sign when transposing"
          />
        </label>
        <fieldset className="flex flex-wrap gap-4 sm:col-span-2 lg:col-span-3">
          <legend className="sr-only">Evidence for classification</legend>
          <label className={check}>
            <input
              type="checkbox"
              checked={form.rushed}
              onChange={(e) => set('rushed', e.target.checked)}
            />
            Rushed
          </label>
          <label className={check}>
            <input
              type="checkbox"
              checked={form.misread}
              onChange={(e) => set('misread', e.target.checked)}
            />
            Misread the question
          </label>
          <label className={check}>
            <input
              type="checkbox"
              checked={form.knewConcept}
              onChange={(e) => set('knewConcept', e.target.checked)}
            />
            Knew the concept
          </label>
          <label className={check}>
            <input
              type="checkbox"
              checked={form.slip}
              onChange={(e) => set('slip', e.target.checked)}
            />
            Slip in execution
          </label>
        </fieldset>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
          <button
            type="submit"
            className="btn btn-cyan"
            disabled={saving || rosterLoading || rosterEmpty}
          >
            {saving ? 'Saving…' : editTarget ? 'Save changes' : 'Log mistake & classify'}
          </button>
          {editTarget ? (
            <button type="button" className="btn btn-outline" onClick={cancelEdit}>
              Cancel
            </button>
          ) : null}
        </div>
      </form>
      {formError ? <p className="mt-4 text-sm text-ultra-pink-soft">{formError}</p> : null}
      {result ? (
        <p className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-mist/10 px-3 py-2 text-sm text-mist/85">
          {result.edited ? 'Updated' : 'Logged as'} {result.mistake.id} — classified{' '}
          <TypeBadge type={result.mistake.type} />
          <span className="text-mist/85">{result.verdict.reasons[0]}</span>
        </p>
      ) : null}
    </Panel>
  );
}

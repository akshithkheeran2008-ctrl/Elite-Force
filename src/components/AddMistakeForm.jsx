import { useEffect, useState } from 'react';
import { STUDENTS, SUBJECTS, TESTS, TOPICS } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { Panel, TypeBadge } from './ui.jsx';

const EMPTY = {
  studentId: 'S01',
  subject: 'Mathematics',
  topic: 'Algebra',
  testId: 'T5',
  question: 'Q1',
  marksLost: 2,
  timeTakenSec: 120,
  rushed: false,
  misread: false,
  knewConcept: true,
  slip: true,
  detail: ''
};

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
    addCustomTopic
  } = useApp();
  const [form, setForm] = useState(EMPTY);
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
    const test = TESTS.find((t) => t.id === form.testId);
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
          setForm(EMPTY);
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
    setForm(EMPTY);
    if (editing && onEditDone) onEditDone();
  }

  function cancelEdit() {
    setForm(EMPTY);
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

  const input = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-[#211922] outline-none';
  const check = 'flex items-center gap-2 text-sm text-[rgba(33,25,34,0.6)]';

  return (
    <Panel
      title={editTarget ? `Edit mistake ${editTarget.id}` : 'Log a mistake'}
      subtitle={
        editTarget
          ? 'Change the details below — saving reclassifies the mistake with the engine and writes a new audit entry.'
          : "Classify it with the engine, update the student's profile, and write it to the audit trail — all in one step."
      }
    >
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
          Student
          <select
            className={input}
            value={form.studentId}
            onChange={(e) => set('studentId', e.target.value)}
          >
            {STUDENTS.map((s) => (
              <option key={s.id} value={s.id} className="bg-white">
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
            Subject
            <select
              className={input}
              value={form.subject}
              onChange={(e) => changeSubject(e.target.value)}
            >
              {subjects.map((s) => (
                <option key={s} value={s} className="bg-white">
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
              {subjectError ? <p className="text-xs text-[#B42318]">{subjectError}</p> : null}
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
              className="self-start text-xs font-medium text-[#7C3AED] hover:text-[#6D28D9]"
              onClick={() => setShowSubjectInput(true)}
            >
              + New subject
            </button>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
            Topic
            <select
              className={input}
              value={form.topic}
              onChange={(e) => set('topic', e.target.value)}
              disabled={topics.length === 0}
            >
              {topics.length === 0 ? (
                <option value="" className="bg-white">
                  Add a topic first
                </option>
              ) : (
                topics.map((t) => (
                  <option key={t} value={t} className="bg-white">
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
              {topicError ? <p className="text-xs text-[#B42318]">{topicError}</p> : null}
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
              className="self-start text-xs font-medium text-[#7C3AED] hover:text-[#6D28D9]"
              onClick={() => setShowTopicInput(true)}
            >
              + New topic
            </button>
          )}
        </div>
        <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
          Test
          <select
            className={input}
            value={form.testId}
            onChange={(e) => set('testId', e.target.value)}
          >
            {TESTS.map((t) => (
              <option key={t.id} value={t.id} className="bg-white">
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
          Question
          <input
            className={input}
            value={form.question}
            onChange={(e) => set('question', e.target.value)}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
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
        <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)]">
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
        <label className="flex flex-col gap-1 text-xs font-medium text-[rgba(33,25,34,0.6)] sm:col-span-2">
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
          <button type="submit" className="btn btn-cyan" disabled={saving}>
            {saving ? 'Saving…' : editTarget ? 'Save changes' : 'Log mistake & classify'}
          </button>
          {editTarget ? (
            <button type="button" className="btn btn-outline" onClick={cancelEdit}>
              Cancel
            </button>
          ) : null}
        </div>
      </form>
      {formError ? <p className="mt-4 text-sm text-[#B42318]">{formError}</p> : null}
      {result ? (
        <p className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-[#EFEFEF] px-3 py-2 text-sm text-[rgba(33,25,34,0.6)]">
          {result.edited ? 'Updated' : 'Logged as'} {result.mistake.id} — classified{' '}
          <TypeBadge type={result.mistake.type} />
          <span className="text-[rgba(33,25,34,0.6)]">{result.verdict.reasons[0]}</span>
        </p>
      ) : null}
    </Panel>
  );
}

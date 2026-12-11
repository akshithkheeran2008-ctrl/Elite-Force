import { useState } from 'react';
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
 */

export default function AddMistakeForm() {
  const { addMistake } = useApp();
  const [form, setForm] = useState(EMPTY);
  const [result, setResult] = useState(/** @type {AddResult | null} */ (null));
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }));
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
      out = addMistake({ ...form, date: test ? test.date : '2026-11-30' });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not log the mistake.');
      return;
    }
    if (out && typeof out.then === 'function') {
      setSaving(true);
      out
        .then((resolved) => {
          setResult(resolved);
          setForm((f) => ({ ...EMPTY, studentId: f.studentId }));
        })
        .catch((err) => {
          // The save failed, so nothing was appended — no fake success.
          setFormError(err instanceof Error ? err.message : 'Could not save the mistake.');
        })
        .finally(() => setSaving(false));
      return;
    }
    setResult(out);
    setForm((f) => ({ ...EMPTY, studentId: f.studentId }));
  }

  const topics = TOPICS[form.subject] ?? [];
  const input = 'glass-input w-full rounded-lg px-3 py-2 text-sm text-slate-100 outline-none';
  const check = 'flex items-center gap-2 text-sm text-slate-300';

  return (
    <Panel
      title="Log a mistake"
      subtitle="Classify it with the engine, update the student's profile, and write it to the audit trail — all in one step."
    >
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400">
          Student
          <select
            className={input}
            value={form.studentId}
            onChange={(e) => set('studentId', e.target.value)}
          >
            {STUDENTS.map((s) => (
              <option key={s.id} value={s.id} className="bg-slate-900">
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400">
          Subject
          <select
            className={input}
            value={form.subject}
            onChange={(e) => {
              set('subject', e.target.value);
              set('topic', TOPICS[e.target.value][0]);
            }}
          >
            {SUBJECTS.map((s) => (
              <option key={s} value={s} className="bg-slate-900">
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400">
          Topic
          <select
            className={input}
            value={form.topic}
            onChange={(e) => set('topic', e.target.value)}
          >
            {topics.map((t) => (
              <option key={t} value={t} className="bg-slate-900">
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400">
          Test
          <select
            className={input}
            value={form.testId}
            onChange={(e) => set('testId', e.target.value)}
          >
            {TESTS.map((t) => (
              <option key={t.id} value={t.id} className="bg-slate-900">
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400">
          Question
          <input
            className={input}
            value={form.question}
            onChange={(e) => set('question', e.target.value)}
            required
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400">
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
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400">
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
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-400 sm:col-span-2">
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
        <div className="sm:col-span-2 lg:col-span-3">
          <button type="submit" className="btn btn-cyan" disabled={saving}>
            {saving ? 'Saving…' : 'Log mistake & classify'}
          </button>
        </div>
      </form>
      {formError ? <p className="mt-4 text-sm text-rose-300">{formError}</p> : null}
      {result ? (
        <p className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm text-slate-300">
          Logged as {result.mistake.id} — classified <TypeBadge type={result.mistake.type} />
          <span className="text-slate-400">{result.verdict.reasons[0]}</span>
        </p>
      ) : null}
    </Panel>
  );
}

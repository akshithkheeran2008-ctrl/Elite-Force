/**
 * @file src/pages/AiSolver.jsx
 * AI Question Solver: ask a question in plain words, pick a subject
 * and a difficulty, and get a step-by-step AI answer, personalised
 * with the selected student's recorded weak topics/error types for
 * that subject when such history exists (scoped students only ever
 * get their own; teachers get the student already picked in the UI).
 *
 * Chat-style layout: header, subject/difficulty selectors, the
 * thread, then the ask box directly under the thread — so after
 * reading an answer the next question can be typed straight away
 * (Enter sends, Shift+Enter adds a line; the input is refocused and
 * the newest answer scrolled into view after every reply, success
 * or error). No refresh or remount is ever needed to ask again, and
 * "New thread" clears the conversation in place. Changing the
 * subject mid-thread does not wipe the thread; the builder's
 * subject lock applies to the subject selected for each new
 * question. Prompt history is trimmed oldest-first in the page
 * layer (see aiSolverHistory.js) so long threads never push the
 * new question out of the builder's caps; the thread on screen
 * always keeps the full history. The thread is saved to
 * `ai_interactions` when connected; in demo mode it is session-only
 * and saving is skipped (never blocks the answer).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { SUBJECTS, studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { callAi, isAiErrorNotConfigured } from '../services/aiClient.js';
import {
  AI_DIFFICULTIES,
  buildGroundingSummary,
  buildQuestionSolvePrompt,
  NO_HISTORY_TEXT
} from '../services/aiPrompts.js';
import { saveAiInteraction } from '../services/aiStore.js';
import { getSession } from '../services/auth.js';
import { getSupabaseClient } from '../services/supabase.js';
import { FilterSelect, Panel, StudentSelect } from '../components/ui.jsx';
import { NoLinkedStudent, ViewingLine, useScopedStudent } from './roleDashboardShared.jsx';
import { buildSolverContext } from './aiSolverHistory.js';
import AiAnswer from '../components/ai/AiAnswer.jsx';

/** @typedef {{ role: 'user' | 'ai', text: string }} ThreadEntry */

export default function AiSolverPage() {
  const { students, mistakes, tests, setSelectedStudent, customSubjects } = useApp();
  const nameOf = (id) => students.find((st) => st.id === id)?.name ?? studentName(id);
  // Students and parents only ever solve as their own (or their
  // child's) student: the picker is hidden for them and the selection
  // is forced to the scoped id. Teachers keep the full picker.
  const scoped = useScopedStudent();
  const selectedStudent = scoped.effectiveStudentId;
  const [question, setQuestion] = useState('');
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [difficulty, setDifficulty] = useState('standard');
  const [thread, setThread] = useState(/** @type {ThreadEntry[]} */ ([]));
  const [status, setStatus] = useState(
    /** @type {'idle' | 'loading' | 'success' | 'error'} */ ('idle')
  );
  const [error, setError] = useState('');
  const [notConfigured, setNotConfigured] = useState(false);
  // The question currently being answered, or the one that just
  // failed — shown as the pending entry at the end of the thread so
  // loading/error states live where the answer will appear.
  const [pendingQuestion, setPendingQuestion] = useState(/** @type {string | null} */ (null));
  const inputRef = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
  const threadEndRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const prevStatusRef = useRef(status);

  // Recorded-history context for the student already selected in the
  // UI (forced to the scoped id for students/parents), scoped to the
  // chosen subject. No recorded history -> no context is sent at all.
  const studentContext = useMemo(() => {
    if (!selectedStudent) return '';
    const summary = buildGroundingSummary({
      mistakes,
      studentId: selectedStudent,
      tests,
      subject
    });
    return summary === NO_HISTORY_TEXT ? '' : summary;
  }, [mistakes, selectedStudent, tests, subject]);

  const subjects = useMemo(
    () => [...SUBJECTS, ...customSubjects.filter((s) => !SUBJECTS.includes(s))],
    [customSubjects]
  );

  const isLoading = status === 'loading';
  const isFollowUp = thread.length > 0;
  const showThread = thread.length > 0 || pendingQuestion !== null;

  // After each answer (success OR error): bring the newest entry
  // into view and put the cursor back in the ask box, ready for the
  // next question. Scrolling honours prefers-reduced-motion.
  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;
    if (prev !== 'loading' || (status !== 'success' && status !== 'error')) return;
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    threadEndRef.current?.scrollIntoView?.({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'end'
    });
    inputRef.current?.focus({ preventScroll: true });
  }, [status]);

  /**
   * Ask the AI. `history` is the thread so far; trimmed earlier Q&A
   * plus the new question (always in full) go into the prompt.
   * @param {string} q
   * @param {ThreadEntry[]} history
   */
  async function ask(q, history) {
    const { prompt } = buildQuestionSolvePrompt({
      question: buildSolverContext(history, q),
      subject,
      difficulty,
      studentContext: studentContext || undefined
    });
    setPendingQuestion(q);
    setStatus('loading');
    setError('');
    setNotConfigured(false);
    const result = await callAi({ task: 'question-solve', input: prompt });
    if (!result.ok) {
      setStatus('error');
      setError(result.error);
      setNotConfigured(isAiErrorNotConfigured(result));
      return;
    }
    setThread([...history, { role: 'user', text: q }, { role: 'ai', text: result.text }]);
    setPendingQuestion(null);
    setStatus('success');
    // Best-effort persistence: demo mode has no client, so this is a
    // no-op there and never blocks the answer.
    try {
      const client = await getSupabaseClient();
      const session = client ? await getSession() : null;
      if (client && session) {
        await saveAiInteraction(client, {
          userId: session.id,
          task: 'question-solve',
          input: q,
          outputText: result.text,
          model: result.model ?? ''
        });
      }
    } catch {
      // Persistence failure must not hide the answer.
    }
  }

  function handleSubmit() {
    const q = question.trim();
    if (!q || isLoading) return;
    setQuestion('');
    ask(q, thread);
  }

  /** @param {import('react').KeyboardEvent<HTMLTextAreaElement>} e */
  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  }

  function handleNewThread() {
    if (isLoading) return;
    setThread([]);
    setPendingQuestion(null);
    setStatus('idle');
    setError('');
    setNotConfigured(false);
    inputRef.current?.focus({ preventScroll: true });
  }

  function handleRegenerateLast() {
    const lastQ = [...thread].reverse().find((e) => e.role === 'user');
    if (lastQ && !isLoading) ask(lastQ.text, thread.slice(0, thread.indexOf(lastQ)));
  }

  if (scoped.isScoped && !scoped.scopedId) {
    return <NoLinkedStudent who={scoped.role === 'parent' ? 'child' : 'student'} />;
  }

  const lastAiIndex = thread.map((e) => e.role).lastIndexOf('ai');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-paper">AI Question Solver</h1>
          <p className="mt-1 text-sm text-mist/85">
            Ask any question in plain words. The AI solves it step by step — keep asking follow-ups
            in the same thread, no refresh needed.
          </p>
        </div>
        {scoped.isScoped ? (
          <ViewingLine studentId={selectedStudent} />
        ) : (
          <div className="w-64">
            <StudentSelect
              value={selectedStudent}
              onChange={setSelectedStudent}
              students={students}
            />
          </div>
        )}
      </div>

      <Panel title="Subject and difficulty" subtitle={`For ${nameOf(selectedStudent)}`}>
        <div className="grid gap-3 sm:grid-cols-2">
          <FilterSelect
            label="Subject"
            value={subject}
            onChange={setSubject}
            options={subjects.map((s) => ({ value: s, label: s }))}
          />
          <FilterSelect
            label="Difficulty"
            value={difficulty}
            onChange={setDifficulty}
            options={AI_DIFFICULTIES.map((d) => ({ value: d, label: d }))}
          />
        </div>
      </Panel>

      {showThread ? (
        <Panel
          title="Thread"
          subtitle="Your questions and the labelled AI answers, in order — AI output, never a verified number."
        >
          <div className="space-y-4">
            {thread.map((entry, i) => (
              <div key={i}>
                {entry.role === 'user' ? (
                  <p className="mb-1 text-sm font-semibold text-paper">
                    <span className="text-neon-orange-soft">You:</span> {entry.text}
                  </p>
                ) : (
                  <div className="rounded-lg bg-mist/10 p-3 ring-1 ring-mist/20">
                    <AiAnswer
                      status="success"
                      text={entry.text}
                      onRegenerate={
                        i === lastAiIndex && status === 'success' ? handleRegenerateLast : null
                      }
                    />
                  </div>
                )}
              </div>
            ))}
            {pendingQuestion !== null && (isLoading || status === 'error') ? (
              <div>
                <p className="mb-1 text-sm font-semibold text-paper">
                  <span className="text-neon-orange-soft">You:</span> {pendingQuestion}
                </p>
                <div className="rounded-lg bg-mist/10 p-3 ring-1 ring-mist/20">
                  <AiAnswer
                    status={isLoading ? 'loading' : 'error'}
                    error={error}
                    notConfigured={notConfigured}
                    onRegenerate={status === 'error' ? () => ask(pendingQuestion, thread) : null}
                  />
                </div>
              </div>
            ) : null}
            <div ref={threadEndRef} aria-hidden="true" />
          </div>
          {status === 'success' ? (
            <p className="mt-3 flex items-center gap-2 text-xs text-mist/85">
              <HelpCircle className="h-3.5 w-3.5 text-mist/85" aria-hidden="true" />
              Check the steps against your own working — the AI can be wrong.
            </p>
          ) : null}
        </Panel>
      ) : null}

      <Panel title="Ask a question" subtitle={`For ${nameOf(selectedStudent)}`}>
        {status === 'idle' && thread.length === 0 ? (
          <p className="mb-3 text-sm text-mist/85">
            No answer yet — ask a question here. Answers are labelled AI-generated, never a verified
            number.
          </p>
        ) : null}
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
          Your question
          <textarea
            ref={inputRef}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isLoading}
            rows={4}
            placeholder="e.g. Solve 2x + 6 = 14 and explain each step"
            className="glass-input rounded-lg px-3 py-2 text-sm text-paper outline-none disabled:opacity-60"
          />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn btn-cyan"
            disabled={!question.trim() || isLoading}
            onClick={handleSubmit}
          >
            {isFollowUp ? 'Ask follow-up' : 'Solve it'}
          </button>
          {showThread ? (
            <button
              type="button"
              className="btn btn-outline"
              disabled={isLoading}
              onClick={handleNewThread}
            >
              New thread
            </button>
          ) : null}
          <p className="text-xs text-mist/85">Enter to send · Shift+Enter for a new line</p>
        </div>
      </Panel>
    </div>
  );
}

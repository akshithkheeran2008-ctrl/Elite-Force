/**
 * @file src/pages/AiSolver.jsx
 * AI Question Solver: ask a question in plain words, pick a subject
 * and a difficulty, and get a step-by-step AI answer, personalised
 * with the selected student's recorded weak topics/error types for
 * that subject when such history exists (scoped students only ever
 * get their own; teachers get the student already picked in the UI).
 * Follow-up
 * questions stay in the same thread — each one sends the question
 * plus the earlier Q&A as context. The thread is saved to
 * `ai_interactions` when connected; in demo mode it is session-only
 * and saving is skipped (never blocks the answer).
 */
import { useMemo, useState } from 'react';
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
  const [status, setStatus] = useState(/** @type {'idle' | 'loading' | 'success' | 'error'} */ ('idle'));
  const [error, setError] = useState('');
  const [notConfigured, setNotConfigured] = useState(false);
  const [lastText, setLastText] = useState('');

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

  /**
   * Ask the AI. `history` is the thread so far; the question plus the
   * earlier Q&A go into the prompt as context.
   * @param {string} q
   * @param {ThreadEntry[]} history
   */
  async function ask(q, history) {
    const context =
      history.length > 0
        ? 'Previous exchanges in this thread:\n' +
          history.map((e) => `${e.role === 'user' ? 'Q' : 'A'}: ${e.text}`).join('\n') +
          '\n\nNew question:\n' +
          q
        : q;
    const { prompt } = buildQuestionSolvePrompt({
      question: context,
      subject,
      difficulty,
      studentContext: studentContext || undefined
    });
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
    setLastText(result.text);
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

  function handleAsk() {
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    ask(q, thread);
  }

  function handleFollowUp() {
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    ask(q, thread);
  }

  const isFollowUp = thread.length > 0;

  if (scoped.isScoped && !scoped.scopedId) {
    return <NoLinkedStudent who={scoped.role === 'parent' ? 'child' : 'student'} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-paper">AI Question Solver</h1>
          <p className="mt-1 text-sm text-mist/70">
            Ask any question in plain words. The AI solves it step by step — follow-ups stay in
            the same thread.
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

      <Panel title="Ask a question" subtitle={`For ${nameOf(selectedStudent)}`}>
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
        <label className="mt-3 flex flex-col gap-1 text-xs font-medium text-mist/70">
          Your question
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={4}
            placeholder="e.g. Solve 2x + 6 = 14 and explain each step"
            className="glass-input rounded-lg px-3 py-2 text-sm text-paper outline-none"
          />
        </label>
        <div className="mt-3">
          <button
            type="button"
            className="btn btn-cyan"
            disabled={!question.trim() || status === 'loading'}
            onClick={isFollowUp ? handleFollowUp : handleAsk}
          >
            {isFollowUp ? 'Ask follow-up' : 'Solve it'}
          </button>
        </div>
      </Panel>

      {thread.length > 0 ? (
        <Panel title="Thread" subtitle="Your questions and the AI answers, in order.">
          <div className="space-y-4">
            {thread.map((entry, i) => (
              <div key={i}>
                {entry.role === 'user' ? (
                  <p className="mb-1 text-sm font-semibold text-paper">
                    <span className="text-neon-orange">You:</span> {entry.text}
                  </p>
                ) : (
                  <div className="rounded-lg bg-mist/10 p-3 ring-1 ring-mist/20">
                    <AiAnswer status="success" text={entry.text} />
                  </div>
                )}
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      <Panel title="Latest answer" subtitle="Labelled AI output — never a verified number.">
        <AiAnswer
          status={status}
          text={lastText}
          error={error}
          notConfigured={notConfigured}
          emptyHint="No answer yet — ask a question above."
          onRegenerate={
            thread.length > 0
              ? () => {
                  const lastQ = [...thread].reverse().find((e) => e.role === 'user');
                  if (lastQ) ask(lastQ.text, thread.slice(0, thread.indexOf(lastQ)));
                }
              : null
          }
        />
        {status === 'success' ? (
          <p className="mt-3 flex items-center gap-2 text-xs text-mist/70">
            <HelpCircle className="h-3.5 w-3.5 text-mist/70" aria-hidden="true" />
            Check the steps against your own working — the AI can be wrong.
          </p>
        ) : null}
      </Panel>
    </div>
  );
}

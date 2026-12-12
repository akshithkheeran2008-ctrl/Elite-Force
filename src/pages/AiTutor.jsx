/**
 * @file src/pages/AiTutor.jsx
 * Personal AI Tutor: a chat-style Q&A grounded ONLY in the selected
 * student's recorded history. The grounding summary is computed
 * deterministically from real context data (totals, weak topics and
 * error types by marks lost, weakest subjects, score trend, recent
 * mistakes from the latest test). With no recorded history it says
 * "no recorded history", the UI says so, and the tutor is told to
 * teach from first principles instead of inventing a past. Concepts
 * to revise come from the student's real top topics.
 */
import { useMemo, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import { studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { errorProfile } from '../services/index.js';
import { callAi, isAiErrorNotConfigured } from '../services/aiClient.js';
import { buildGroundingSummary, buildTutorPrompt } from '../services/aiPrompts.js';
import { Panel, StudentSelect } from '../components/ui.jsx';
import { NoLinkedStudent, ViewingLine, useScopedStudent } from './roleDashboardShared.jsx';
import AiAnswer from '../components/ai/AiAnswer.jsx';

/** @typedef {{ role: 'user' | 'ai', text: string }} ThreadEntry */

export default function AiTutorPage() {
  const { students, mistakes, tests, setSelectedStudent } = useApp();
  const nameOf = (id) => students.find((st) => st.id === id)?.name ?? studentName(id);
  // Students and parents only ever tutor as their own (or their
  // child's) student: the picker is hidden for them and the selection
  // is forced to the scoped id. Teachers keep the full picker.
  const scoped = useScopedStudent();
  const selectedStudent = scoped.effectiveStudentId;
  const [question, setQuestion] = useState('');
  const [thread, setThread] = useState(/** @type {ThreadEntry[]} */ ([]));
  const [status, setStatus] = useState(/** @type {'idle' | 'loading' | 'success' | 'error'} */ ('idle'));
  const [error, setError] = useState('');
  const [notConfigured, setNotConfigured] = useState(false);
  const [lastText, setLastText] = useState('');

  const profile = useMemo(
    () => errorProfile(mistakes, selectedStudent),
    [mistakes, selectedStudent]
  );
  const historySummary = useMemo(
    () =>
      buildGroundingSummary({
        mistakes,
        studentId: selectedStudent,
        tests
      }),
    [mistakes, selectedStudent, tests]
  );
  const hasHistory = profile.totalMistakes > 0;
  const reviseTopics = useMemo(() => profile.byTopic.slice(0, 3), [profile]);

  /** @param {string} q @param {ThreadEntry[]} history */
  async function ask(q, history) {
    const context =
      history.length > 0
        ? 'Earlier in this chat:\n' +
          history.map((e) => `${e.role === 'user' ? 'Q' : 'A'}: ${e.text}`).join('\n') +
          '\n\nNew question:\n' +
          q
        : q;
    const { prompt } = buildTutorPrompt({
      question: context,
      historySummary,
      studentName: nameOf(selectedStudent)
    });
    setStatus('loading');
    setError('');
    setNotConfigured(false);
    const result = await callAi({ task: 'tutor', input: prompt });
    if (!result.ok) {
      setStatus('error');
      setError(result.error);
      setNotConfigured(isAiErrorNotConfigured(result));
      return;
    }
    setThread([...history, { role: 'user', text: q }, { role: 'ai', text: result.text }]);
    setLastText(result.text);
    setStatus('success');
  }

  function handleAsk() {
    const q = question.trim();
    if (!q) return;
    setQuestion('');
    ask(q, thread);
  }

  if (scoped.isScoped && !scoped.scopedId) {
    return <NoLinkedStudent who={scoped.role === 'parent' ? 'child' : 'student'} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-paper">Personal AI Tutor</h1>
          <p className="mt-1 text-sm text-mist/85">
            Grounded in {nameOf(selectedStudent)}&apos;s own recorded mistakes —{' '}
            {profile.totalMistakes} mistakes, {profile.totalMarksLost} marks lost. The tutor only
            knows what is actually recorded.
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

      {!hasHistory ? (
        <div role="alert" className="rounded-lg bg-neon-orange/10 p-3 ring-1 ring-neon-orange/40">
          <p className="text-sm font-semibold text-neon-orange-soft">No recorded history</p>
          <p className="mt-1 text-sm text-mist/85">
            {nameOf(selectedStudent)} has no recorded mistakes yet, so the tutor has nothing
            to ground its answers in. It will teach from first principles and will not invent a
            history.
          </p>
        </div>
      ) : null}

      <Panel
        title="Concepts to revise"
        subtitle="From this student's real weakest topics — most marks lost first."
      >
        {reviseTopics.length === 0 ? (
          <p className="text-sm text-mist/85">No topics recorded yet.</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5 text-sm text-mist/85">
            {reviseTopics.map((t) => (
              <li key={`${t.subject}-${t.topic}`}>
                {t.topic} ({t.subject}) — {t.count} mistakes, {t.marksLost} marks lost
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Ask your tutor" subtitle="Answers use only the recorded history above.">
        <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
          Your question
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={3}
            placeholder="e.g. Why do I keep losing marks in Algebra?"
            className="glass-input rounded-lg px-3 py-2 text-sm text-paper outline-none"
          />
        </label>
        <div className="mt-3">
          <button
            type="button"
            className="btn btn-cyan"
            disabled={!question.trim() || status === 'loading'}
            onClick={handleAsk}
          >
            Ask tutor
          </button>
        </div>
      </Panel>

      {thread.length > 0 ? (
        <Panel title="Chat" subtitle="Your questions and the tutor's answers, in order.">
          <div className="space-y-4">
            {thread.map((entry, i) => (
              <div key={i}>
                {entry.role === 'user' ? (
                  <p className="mb-1 text-sm font-semibold text-paper">
                    <span className="text-neon-orange-soft">You:</span> {entry.text}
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

      <Panel title="Latest answer" subtitle="Labelled AI output — grounded in recorded history only.">
        <AiAnswer
          status={status}
          text={lastText}
          error={error}
          notConfigured={notConfigured}
          emptyHint="No answer yet — ask the tutor a question above."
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
          <p className="mt-3 flex items-center gap-2 text-xs text-mist/85">
            <MessagesSquare className="h-3.5 w-3.5 text-mist/85" aria-hidden="true" />
            If an answer mentions a mistake that is not in the recorded history, it is wrong —
            check the Error Profile.
          </p>
        ) : null}
      </Panel>
    </div>
  );
}

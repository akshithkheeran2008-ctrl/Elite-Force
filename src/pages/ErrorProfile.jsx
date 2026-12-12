import { useMemo, useState } from 'react';
import { AlertTriangle, Repeat, Target, TrendingDown } from 'lucide-react';
import { ERROR_TYPES, ERROR_TYPE_LABELS, studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { errorProfile } from '../services/index.js';
import { NoLinkedStudent, ViewingLine, useScopedStudent } from './roleDashboardShared.jsx';
import { callAi, isAiErrorNotConfigured } from '../services/aiClient.js';
import {
  buildGroundingSummary,
  buildMistakeAnalysisPrompt
} from '../services/aiPrompts.js';
import AiAnswer from '../components/ai/AiAnswer.jsx';
import AddMistakeForm from '../components/AddMistakeForm.jsx';
import { BarRow, FilterSelect, Panel, StatCard, StudentSelect, TypeBadge } from '../components/ui.jsx';

export default function ErrorProfilePage() {
  const { students, mistakes, tests, setSelectedStudent, isOwnMistake, deleteMistake } = useApp();
  const nameOf = (id) => students.find((st) => st.id === id)?.name ?? studentName(id);
  // Students and parents only ever see their own (or their child's)
  // student: the picker is hidden for them and the selection is forced
  // to the scoped id. Teachers keep the full picker.
  const scoped = useScopedStudent();
  const selectedStudent = scoped.effectiveStudentId;
  // The mistake being edited (null = no edit in progress); the form only
  // renders while an edit is open, so the page is unchanged otherwise.
  const [editing, setEditing] = useState(
    /** @type {import('../services/profile.js').ClassifiedMistake | null} */ (null)
  );
  const [confirmingDelete, setConfirmingDelete] = useState(null);
  const [listError, setListError] = useState('');
  // AI Mistake Analyzer state (own section below the mistake list).
  const [analyseId, setAnalyseId] = useState('');
  const [aiStatus, setAiStatus] = useState(/** @type {'idle' | 'loading' | 'success' | 'error'} */ ('idle'));
  const [aiText, setAiText] = useState('');
  const [aiError, setAiError] = useState('');
  const [aiNotConfigured, setAiNotConfigured] = useState(false);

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
  const profile = useMemo(
    () => errorProfile(mistakes, selectedStudent),
    [mistakes, selectedStudent]
  );
  const mine = useMemo(
    () => mistakes.filter((m) => m.studentId === selectedStudent),
    [mistakes, selectedStudent]
  );
  const maxTopicMarks = Math.max(...profile.byTopic.map((t) => t.marksLost), 1);
  const maxTestMarks = Math.max(...profile.perTest.map((t) => t.marksLost), 1);

  const selectedMistake = mine.find((m) => m.id === analyseId) ?? null;

  /** Send the selected mistake + a factual profile summary to the AI. */
  async function analyseMistake() {
    if (!selectedMistake) return;
    const { prompt } = buildMistakeAnalysisPrompt({
      mistake: {
        subject: selectedMistake.subject,
        topic: selectedMistake.topic,
        type: selectedMistake.type,
        marksLost: selectedMistake.marksLost,
        question: selectedMistake.question,
        detail: selectedMistake.detail
      },
      // Grounding from this student's real history, including the
      // repeat-topic / similar-past-mistake counts for this mistake.
      groundingSummary: buildGroundingSummary({
        mistakes: mine,
        studentId: selectedStudent,
        tests,
        focus: selectedMistake
      })
    });
    setAiStatus('loading');
    setAiError('');
    setAiNotConfigured(false);
    const result = await callAi({ task: 'mistake-analysis', input: prompt });
    if (!result.ok) {
      setAiStatus('error');
      setAiError(result.error);
      setAiNotConfigured(isAiErrorNotConfigured(result));
      return;
    }
    setAiText(result.text);
    setAiStatus('success');
  }

  if (scoped.isScoped && !scoped.scopedId) {
    return <NoLinkedStudent who={scoped.role === 'parent' ? 'child' : 'student'} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-paper">Error Profile</h1>
          <p className="mt-1 text-sm text-mist/70">
            One student's whole failure pattern: what they get wrong, where, and how often it
            repeats.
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Mistakes"
          value={profile.totalMistakes}
          sub={`${nameOf(selectedStudent)} · 5 tests`}
          icon={Target}
          accent="text-lilac"
        />
        <StatCard
          label="Marks lost"
          value={profile.totalMarksLost}
          sub={`${profile.avgMarksLostPerMistake} per mistake on average`}
          icon={TrendingDown}
          accent="text-neon-green"
        />
        <StatCard
          label="Top error type"
          value={ERROR_TYPE_LABELS[profile.topType]}
          sub={`${profile.topTypeMarksLost} marks · ${profile.topTypeSharePct}% of mistakes`}
          icon={AlertTriangle}
          accent="text-ultra-pink"
        />
        <StatCard
          label="Repeat topics"
          value={profile.repeatTopics.length}
          sub="Topics wrong 3+ times"
          icon={Repeat}
          accent="text-neon-orange"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="By error type"
          subtitle="Share of this student's mistakes and the marks each type cost."
        >
          {ERROR_TYPES.map((t) => (
            <BarRow
              key={t}
              label={ERROR_TYPE_LABELS[t]}
              value={profile.byType[t].marksLost}
              max={Math.max(...Object.values(profile.byType).map((r) => r.marksLost), 1)}
              display={`${profile.byType[t].count} mistakes · ${profile.byType[t].marksLost} marks · ${profile.byType[t].sharePct}%`}
              barClass={
                t === 'conceptual'
                  ? 'bg-ultra-pink'
                  : t === 'careless'
                    ? 'bg-neon-orange'
                    : t === 'time-pressure'
                      ? 'bg-teal-blue'
                      : 'bg-lilac'
              }
            />
          ))}
        </Panel>
        <Panel title="By subject" subtitle="Where the marks are leaking.">
          {profile.bySubject.map((row) => (
            <BarRow
              key={row.subject}
              label={row.subject}
              value={row.marksLost}
              max={Math.max(...profile.bySubject.map((r) => r.marksLost), 1)}
              display={`${row.count} mistakes · ${row.marksLost} marks`}
            />
          ))}
        </Panel>
      </div>

      <Panel
        title="Topics, ranked by marks lost"
        subtitle="A topic wrong 3+ times is a repeat — it is a pattern, not bad luck."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-mist/70">
                <th className="py-2">Topic</th>
                <th className="py-2">Subject</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">Repeat?</th>
              </tr>
            </thead>
            <tbody>
              {profile.byTopic.map((row) => (
                <tr key={`${row.subject}-${row.topic}`} className="border-t border-mist/20">
                  <td className="py-2 font-medium text-paper">{row.topic}</td>
                  <td className="py-2 text-mist/70">{row.subject}</td>
                  <td className="py-2 font-mono text-mist/70">{row.count}</td>
                  <td className="py-2 font-mono text-paper"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ultra-pink" aria-hidden="true" />{row.marksLost}</td>
                  <td className="py-2">
                    {row.count >= 3 ? (
                      <span className="rounded-full bg-mist/10 px-2.5 py-0.5 text-xs font-semibold text-paper ring-1 ring-mist/20">
                        Repeat ×{row.count}
                      </span>
                    ) : (
                      <span className="text-mist/70">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Marks lost per test" subtitle="Is the pattern getting better or worse?">
        {profile.perTest.map((t) => (
          <BarRow
            key={t.testId}
            label={t.testId}
            value={t.marksLost}
            max={maxTestMarks}
            display={`${t.count} mistakes · ${t.marksLost} marks`}
          />
        ))}
        <p className="mt-2 text-xs text-mist/70">
          Top topic overall: {profile.byTopic[0]?.topic} — {profile.byTopic[0]?.count} mistakes,{' '}
          {profile.byTopic[0]?.marksLost} marks lost (max topic bar: {maxTopicMarks} marks).
        </p>
      </Panel>

      {editing ? <AddMistakeForm editTarget={editing} onEditDone={() => setEditing(null)} /> : null}

      <Panel
        title={`${nameOf(selectedStudent)} — every mistake`}
        subtitle="Newest test first."
      >
        {listError ? <p className="mb-3 text-sm text-paper"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ultra-pink" aria-hidden="true" />{listError}</p> : null}
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 glass-strong">
              <tr className="text-xs uppercase tracking-wide text-mist/70">
                <th className="py-2">Test</th>
                <th className="py-2">Subject / Topic</th>
                <th className="py-2">Type</th>
                <th className="py-2">Marks</th>
                <th className="py-2">Time</th>
                <th className="py-2">What happened</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {[...mine].reverse().map((m) => (
                <tr key={m.id} className="border-t border-mist/20">
                  <td className="py-2 font-mono text-xs text-mist/70">{m.testId}</td>
                  <td className="py-2 text-mist/70">
                    {m.subject} / {m.topic}
                  </td>
                  <td className="py-2">
                    <TypeBadge type={m.type} />
                  </td>
                  <td className="py-2 font-mono text-paper"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ultra-pink" aria-hidden="true" />{m.marksLost}</td>
                  <td className="py-2 font-mono text-xs text-mist/70">
                    {m.timeTakenSec}s / {m.timeAllocatedSec}s
                  </td>
                  <td className="py-2 text-mist/70">{m.detail}</td>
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
        </div>
      </Panel>

      <Panel
        title="AI Mistake Analyzer"
        subtitle="Pick one of this student&apos;s mistakes and ask the AI why it happened and how to fix it. The AI answer is labelled; the engine verdict beside it is verified analytics."
      >
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div className="w-96 max-w-full">
            <FilterSelect
              label="Mistake"
              value={analyseId}
              onChange={setAnalyseId}
              options={[
                { value: '', label: 'Pick a mistake…' },
                ...mine.map((m) => ({
                  value: m.id,
                  label: `${m.testId} · ${m.subject} / ${m.topic} · ${m.marksLost} marks · ${m.detail}`
                }))
              ]}
            />
          </div>
          <button
            type="button"
            className="btn btn-cyan"
            disabled={!selectedMistake || aiStatus === 'loading'}
            onClick={analyseMistake}
          >
            Analyse with AI
          </button>
        </div>
        <AiAnswer
          status={aiStatus}
          text={aiText}
          error={aiError}
          notConfigured={aiNotConfigured}
          emptyHint="No analysis yet — pick a mistake and analyse it."
          onRegenerate={selectedMistake ? analyseMistake : null}
          deterministic={
            selectedMistake ? (
              <div className="text-sm text-mist/70">
                <p>
                  <span className="font-semibold text-paper">Engine verdict: </span>
                  {ERROR_TYPE_LABELS[selectedMistake.type] ?? selectedMistake.type} —{' '}
                  {selectedMistake.marksLost} marks lost in {selectedMistake.testId},{' '}
                  {selectedMistake.subject} / {selectedMistake.topic}.
                </p>
                <p className="mt-1 text-mist/70">{selectedMistake.detail}</p>
                <p className="mt-1 text-mist/70">
                  {nameOf(selectedStudent)}: {profile.totalMistakes} mistakes,{' '}
                  {profile.totalMarksLost} marks lost overall.
                </p>
              </div>
            ) : null
          }
        />
      </Panel>
    </div>
  );
}

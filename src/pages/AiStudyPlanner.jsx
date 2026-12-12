/**
 * @file src/pages/AiStudyPlanner.jsx
 * AI Study Planner: pick an exam date (must be in the future),
 * hours per day (0.5-12), subjects, and weak topics — prefilled from
 * the selected student's real weakest topics (byTopic top 3) and
 * editable. The prompt also carries the recorded grounding summary
 * (error-type breakdown, marks lost per weak topic, trend) so the
 * plan prioritises by marks actually lost; user-edited topics with
 * no recorded match are sent without invented marks. "Generate
 * plan" calls the AI; the day-by-day schedule
 * renders as a checkable list (tolerant of imperfect formatting).
 * "Re-plan" regenerates using the completed-task state. Plans
 * persist: demo mode in memory (studyPlans.js), connected mode in
 * the `study_plans` table.
 */
import { useEffect, useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { SUBJECTS, studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { errorProfile } from '../services/index.js';
import { callAi, isAiErrorNotConfigured } from '../services/aiClient.js';
import {
  buildGroundingSummary,
  buildStudyPlanPrompt,
  NO_HISTORY_TEXT
} from '../services/aiPrompts.js';
import { getSession } from '../services/auth.js';
import { getSupabaseClient } from '../services/supabase.js';
import {
  loadStudyPlans,
  saveStudyPlan
} from '../services/studyPlans.js';
import {
  parseStudyPlanDays,
  todayLocalDateString,
  validateStudyPlanInputs
} from '../components/ai/aiHelpers.js';
import { Panel, StudentSelect } from '../components/ui.jsx';
import { NoLinkedStudent, ViewingLine, useScopedStudent } from './roleDashboardShared.jsx';
import AiAnswer from '../components/ai/AiAnswer.jsx';

/** @typedef {{ title: string, lines: string[] }} PlanDay */

export default function AiStudyPlannerPage() {
  const { students, mistakes, tests, setSelectedStudent, customSubjects } = useApp();
  const nameOf = (id) => students.find((st) => st.id === id)?.name ?? studentName(id);
  // Students and parents only ever plan for their own (or their
  // child's) student: the picker is hidden for them and the selection
  // is forced to the scoped id. Teachers keep the full picker.
  const scoped = useScopedStudent();
  const selectedStudent = scoped.effectiveStudentId;
  const [examDate, setExamDate] = useState('');
  const [hoursPerDay, setHoursPerDay] = useState(2);
  const [subjects, setSubjects] = useState(/** @type {string[]} */ ([SUBJECTS[0]]));
  const [weakTopicsText, setWeakTopicsText] = useState('');
  const [status, setStatus] = useState(/** @type {'idle' | 'loading' | 'success' | 'error'} */ ('idle'));
  const [error, setError] = useState('');
  const [notConfigured, setNotConfigured] = useState(false);
  const [validationErrors, setValidationErrors] = useState(/** @type {string[]} */ ([]));
  const [days, setDays] = useState(/** @type {PlanDay[]} */ ([]));
  const [lastText, setLastText] = useState('');
  const [completed, setCompleted] = useState(/** @type {Set<string>} */ (new Set()));
  const [savedNote, setSavedNote] = useState('');
  const [savedPlans, setSavedPlans] = useState(/** @type {{ id: string, examDate: string, hoursPerDay: number, createdAt: string }[]} */ ([]));

  const profile = useMemo(
    () => errorProfile(mistakes, selectedStudent),
    [mistakes, selectedStudent]
  );

  // Prefill weak topics from the selected student's real weakest
  // topics (top 3 by marks lost). Editable — the text field owns it
  // after prefill, so switching students refills it.
  useEffect(() => {
    setWeakTopicsText(profile.byTopic.slice(0, 3).map((t) => t.topic).join(', '));
  }, [profile]);

  const groundingSummary = useMemo(() => {
    const summary = buildGroundingSummary({
      mistakes,
      studentId: selectedStudent,
      tests
    });
    return summary === NO_HISTORY_TEXT ? '' : summary;
  }, [mistakes, selectedStudent, tests]);

  const allSubjects = useMemo(
    () => [...SUBJECTS, ...customSubjects.filter((s) => !SUBJECTS.includes(s))],
    [customSubjects]
  );

  /** @param {string} s @param {boolean} checked */
  function toggleSubject(s, checked) {
    setSubjects((prev) =>
      checked ? [...prev, s] : prev.filter((x) => x !== s)
    );
  }

  /** @param {string} key */
  function toggleTask(key) {
    setCompleted((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  /** @param {boolean} isReplan */
  async function generate(isReplan) {
    const weakTopics = weakTopicsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const check = validateStudyPlanInputs({ examDate, hoursPerDay, subjects });
    setValidationErrors(check.errors);
    if (!check.ok) return;
    const completedList = [...completed];
    // Annotate each editable weak topic with its recorded count/marks
    // when it matches a real topic; unmatched (user-added) topics go
    // as plain names — marks are never invented for them.
    const annotatedWeakTopics = weakTopics.map((topic) => {
      const match = profile.byTopic.find(
        (t) => t.topic.toLowerCase() === topic.toLowerCase()
      );
      return match
        ? { topic, count: match.count, marksLost: match.marksLost }
        : topic;
    });
    const { prompt: fullPrompt } = buildStudyPlanPrompt({
      examDate,
      hoursPerDay,
      subjects,
      weakTopics: annotatedWeakTopics,
      groundingSummary: groundingSummary || undefined,
      completedTasks: isReplan ? completedList : undefined
    });
    setStatus('loading');
    setError('');
    setNotConfigured(false);
    setSavedNote('');
    const result = await callAi({ task: 'study-plan', input: fullPrompt });
    if (!result.ok) {
      setStatus('error');
      setError(result.error);
      setNotConfigured(isAiErrorNotConfigured(result));
      return;
    }
    setLastText(result.text);
    setDays(parseStudyPlanDays(result.text));
    setStatus('success');
    // Best-effort persistence: demo mode keeps it in memory.
    try {
      const client = await getSupabaseClient();
      const session = client ? await getSession() : null;
      const userId = session ? session.id : 'demo';
      const saved = await saveStudyPlan(client, {
        userId,
        studentId: selectedStudent,
        examDate,
        hoursPerDay,
        planJson: { text: result.text, days: parseStudyPlanDays(result.text) }
      });
      if (saved.ok) {
        setSavedNote(
          saved.demo
            ? 'Plan saved for this session (demo mode — in memory only).'
            : 'Plan saved to your study plans.'
        );
        const loaded = await loadStudyPlans(client, userId);
        if (loaded.ok) {
          setSavedPlans(
            loaded.plans.map((p) => ({
              id: p.id,
              examDate: p.examDate,
              hoursPerDay: p.hoursPerDay,
              createdAt: p.createdAt
            }))
          );
        }
      }
    } catch {
      // Persistence failure must not hide the plan.
    }
  }

  if (scoped.isScoped && !scoped.scopedId) {
    return <NoLinkedStudent who={scoped.role === 'parent' ? 'child' : 'student'} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-paper">AI Study Planner</h1>
          <p className="mt-1 text-sm text-mist/85">
            A day-by-day revision plan up to your exam, built around{' '}
            {nameOf(selectedStudent)}&apos;s weakest topics.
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

      <Panel title="Plan inputs" subtitle="Weak topics are prefilled from the student's real weakest topics — edit them freely.">
        {validationErrors.length > 0 ? (
          <div role="alert" className="mb-3 rounded-lg bg-ultra-pink/10 p-3 ring-1 ring-ultra-pink/40">
            {validationErrors.map((e) => (
              <p key={e} className="text-sm text-paper">
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ultra-pink" aria-hidden="true" />
                {e}
              </p>
            ))}
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
            Exam date
            <input
              type="date"
              value={examDate}
              min={todayLocalDateString()}
              onChange={(e) => setExamDate(e.target.value)}
              className="glass-input rounded-lg px-3 py-2 text-sm text-paper outline-none"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-mist/85">
            Available hours per day (0.5–12)
            <input
              type="number"
              min={0.5}
              max={12}
              step={0.5}
              value={hoursPerDay}
              onChange={(e) => setHoursPerDay(Number(e.target.value))}
              className="glass-input rounded-lg px-3 py-2 text-sm text-paper outline-none"
            />
          </label>
        </div>
        <fieldset className="mt-3">
          <legend className="text-xs font-medium text-mist/85">Subjects</legend>
          <div className="mt-1 flex flex-wrap gap-3">
            {allSubjects.map((s) => (
              <label key={s} className="flex items-center gap-1.5 text-sm text-mist/85">
                <input
                  type="checkbox"
                  checked={subjects.includes(s)}
                  onChange={(e) => toggleSubject(s, e.target.checked)}
                />
                {s}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-3 flex flex-col gap-1 text-xs font-medium text-mist/85">
          Weak topics (comma-separated)
          <input
            type="text"
            value={weakTopicsText}
            onChange={(e) => setWeakTopicsText(e.target.value)}
            placeholder="Algebra, Trigonometry"
            className="glass-input rounded-lg px-3 py-2 text-sm text-paper outline-none"
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-cyan"
            disabled={status === 'loading'}
            onClick={() => generate(false)}
          >
            Generate plan
          </button>
          {days.length > 0 ? (
            <button
              type="button"
              className="btn btn-outline"
              disabled={status === 'loading'}
              onClick={() => generate(true)}
            >
              Re-plan
            </button>
          ) : null}
        </div>
      </Panel>

      {days.length > 0 ? (
        <Panel
          title="Your plan"
          subtitle="Tick tasks off as you finish them — Re-plan builds on what is done."
        >
          <div className="space-y-4">
            {days.map((day) => (
              <div key={day.title}>
                <h3 className="mb-2 text-sm font-bold text-paper">{day.title}</h3>
                <ul className="space-y-1.5">
                  {day.lines.map((line) => {
                    const key = `${day.title}::${line}`;
                    return (
                      <li key={key} className="flex items-start gap-2 text-sm text-mist/85">
                        <input
                          type="checkbox"
                          checked={completed.has(key)}
                          onChange={() => toggleTask(key)}
                          aria-label={`Mark complete: ${line}`}
                          className="mt-0.5"
                        />
                        <span className={completed.has(key) ? 'line-through text-mist/85' : ''}>
                          {line}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-mist/85">
            {completed.size} task{completed.size === 1 ? '' : 's'} completed.
          </p>
        </Panel>
      ) : null}

      <Panel title="AI plan text" subtitle="Labelled AI output — the schedule above is parsed from this text.">
        <AiAnswer
          status={status}
          text={lastText}
          error={error}
          notConfigured={notConfigured}
          emptyHint="No plan yet — fill in the inputs and generate one."
          onRegenerate={days.length > 0 ? () => generate(false) : null}
        />
        {savedNote ? <p className="mt-3 text-xs text-paper">{savedNote}</p> : null}
      </Panel>

      {savedPlans.length > 0 ? (
        <Panel title="Saved plans" subtitle="Plans saved in this session (demo) or your account (connected).">
          <ul className="space-y-1 text-sm text-mist/85">
            {savedPlans.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <CalendarDays className="h-3.5 w-3.5 text-mist/85" aria-hidden="true" />
                Exam {p.examDate} · {p.hoursPerDay} hours/day
                {p.createdAt ? ` · saved ${p.createdAt.slice(0, 10)}` : ''}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

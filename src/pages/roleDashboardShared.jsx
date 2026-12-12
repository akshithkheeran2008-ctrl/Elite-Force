/**
 * @file Shared pieces for the three role dashboards and the scoped
 * pages: the teacher-feedback list, the fix-plan step list, the
 * "no student linked" empty state, and the hook that forces a
 * student/parent's selection to their own scoped student.
 */
import { useEffect } from 'react';
import { studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { Panel, TypeBadge } from '../components/ui.jsx';
import { scopedStudentId } from '../services/access.js';

/**
 * useAuth() throws outside an AuthProvider. Some existing tests
 * render pages under AppProvider only, and those pages must keep
 * working there (as the unscoped, teacher-style view) instead of
 * crashing. In the real app every page renders inside AuthProvider,
 * so this only ever kicks in for those tests.
 */
export function useAuthSafe() {
  try {
    return useAuth();
  } catch {
    return {
      user: null,
      profile: null,
      role: null,
      isTeacher: false,
      isStudent: false,
      isParent: false
    };
  }
}

/**
 * Sort teacher-feedback rows newest first (createdAt is an ISO string).
 * Generic so the caller's row shape (id, body, …) survives the sort.
 * @template T
 * @param {(T & { createdAt?: string })[]} feedback
 * @returns {(T & { createdAt?: string })[]}
 */
export function sortFeedbackNewest(feedback) {
  return [...feedback].sort((a, b) =>
    String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))
  );
}

/**
 * Format an ISO timestamp as a short local date, or '—' when missing.
 * @param {string | undefined} createdAt
 */
export function feedbackDate(createdAt) {
  if (!createdAt) return '—';
  const d = new Date(createdAt);
  return Number.isNaN(d.getTime())
    ? createdAt
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/**
 * List of teacher-feedback rows for one student (newest first), with
 * an honest empty state when there is none.
 * @param {{ feedback: { id: string, studentId: string, teacherId?: string, teacherName?: string, body: string, createdAt?: string }[], emptyText: string }} props
 */
export function FeedbackList({ feedback, emptyText }) {
  const rows = sortFeedbackNewest(feedback);
  if (rows.length === 0) return <p className="text-sm text-mist/85">{emptyText}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((f) => (
        <li key={f.id} className="min-w-0 rounded-xl border border-mist/20 bg-mist/10 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="min-w-0 text-sm font-semibold break-words text-paper">
              {f.teacherName ?? 'Teacher'}
            </p>
            <p className="font-mono text-xs text-mist/85">{feedbackDate(f.createdAt)}</p>
          </div>
          <p className="mt-1 text-sm leading-relaxed break-words text-mist/85">{f.body}</p>
        </li>
      ))}
    </ul>
  );
}

/**
 * Render a fixPlan() result as numbered steps — the plan's real
 * actions and drills, never invented text. Empty when the student has
 * no recorded mistakes yet.
 * @param {{ plan: { steps: import('../services/fixPlan.js').FixStep[], totalRecoverable: number, totalMarksLost: number } }} props
 */
export function FixPlanSteps({ plan }) {
  if (plan.steps.length === 0) {
    return (
      <p className="text-sm text-mist/85">
        No recommendations yet — log a mistake and the plan will be built from it.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-mist/85">
        About {plan.totalRecoverable} of {plan.totalMarksLost} marks lost are recoverable at the
        plan&apos;s 70% fix rate.
      </p>
      {/* Step cards are bg-prussian-deep/50, NOT bg-mist/10: the inner
          What-to-do/drill boxes are bg-mist/10 and the TypeBadge tint
          sits on the card — mist/10 nested on mist/10 lightens the
          backdrop until mist/85 text (3.96:1) and ultra-pink-soft
          badge text (3.72:1) fail AA (axe color-contrast). On
          deep/50 they measure 5.79:1 and 5.52:1. */}
      {plan.steps.map((step) => (
        <div
          key={step.rank}
          className="min-w-0 rounded-xl border border-mist/20 bg-prussian-deep/50 p-3 sm:p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="label">Step {step.rank}</p>
              <h3 className="font-display mt-1 text-base font-bold break-words text-paper">
                {step.focus}
              </h3>
              <p className="mt-1 text-sm text-mist/85">
                {step.mistakes} mistakes · {step.marksLost} marks lost ·{' '}
                <span className="text-paper">
                  <span
                    className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-paper"
                    aria-hidden="true"
                  />
                  ~{step.estimatedRecovery} marks recoverable
                </span>
              </p>
            </div>
            <TypeBadge type={step.errorType} />
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div className="min-w-0 rounded-xl bg-mist/10 p-3">
              <p className="label mb-1">What to do</p>
              <p className="text-sm leading-relaxed break-words text-mist/85">{step.action}</p>
            </div>
            <div className="min-w-0 rounded-xl bg-mist/10 p-3">
              <p className="label mb-1">The drill</p>
              <p className="text-sm leading-relaxed break-words text-mist/85">{step.drill}</p>
            </div>
          </div>
          <p className="mt-3 font-mono text-xs text-mist/85">
            {step.sessionsPerWeek} sessions/week · {step.weeks} weeks · re-test the topic in the
            next test
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * Honest empty state for a student/parent account with no linked
 * student: never show another student's data as a fallback.
 * @param {{ who: 'student' | 'child' }} props
 */
export function NoLinkedStudent({ who }) {
  return (
    <div className="space-y-5">
      <Panel title={who === 'child' ? 'Parent Dashboard' : 'My Dashboard'}>
        <p className="text-sm leading-relaxed text-mist/85">
          {who === 'child'
            ? 'No child is linked to this account yet.'
            : 'No student is linked to this account yet.'}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-mist/85">
          Ask your teacher or school admin to link{' '}
          {who === 'child' ? 'your child' : 'your student record'} to this account. Until then there
          is nothing to show here — no other student&apos;s data is displayed.
        </p>
      </Panel>
    </div>
  );
}

/**
 * Scope hook for the existing analytics pages (Error Profile, Fix
 * Plan, AI Solver, AI Tutor, Study Planner, Patterns). For a student
 * or parent it forces the shared selection to their scoped student
 * and reports the effective student id; teachers keep the full
 * picker and the selection they chose.
 * @returns {{ scopedId: string | null, isScoped: boolean, effectiveStudentId: string, profile: import('../services/auth.js').Profile | null, role: string | null }}
 */
export function useScopedStudent() {
  const { profile, role } = useAuthSafe();
  const { selectedStudent, setSelectedStudent } = useApp();
  const scopedId = scopedStudentId(profile);
  const isScoped = role === 'student' || role === 'parent';

  useEffect(() => {
    if (isScoped && scopedId && selectedStudent !== scopedId) {
      setSelectedStudent(scopedId);
    }
  }, [isScoped, scopedId, selectedStudent, setSelectedStudent]);

  return {
    scopedId,
    isScoped,
    effectiveStudentId: isScoped ? (scopedId ?? '') : selectedStudent,
    profile,
    role
  };
}

/**
 * The "Viewing: <name>" line shown to students/parents in place of
 * the student picker.
 * @param {{ studentId: string }} props
 */
export function ViewingLine({ studentId }) {
  return (
    <p className="text-sm break-words text-mist/85">
      Viewing: <span className="font-semibold text-paper">{studentName(studentId)}</span>
    </p>
  );
}

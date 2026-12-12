import { useMemo } from 'react';
import { CalendarCheck, ListChecks, Target } from 'lucide-react';
import { studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { errorProfile, fixPlan } from '../services/index.js';
import { Panel, StatCard, StudentSelect, TypeBadge } from '../components/ui.jsx';
import { NoLinkedStudent, ViewingLine, useScopedStudent } from './roleDashboardShared.jsx';

export default function FixPlanPage() {
  const { mistakes, students, setSelectedStudent } = useApp();
  // Students and parents only ever see their own (or their child's)
  // student: the picker is hidden for them and the selection is forced
  // to the scoped id. Teachers keep the full picker.
  const scoped = useScopedStudent();
  const selectedStudent = scoped.effectiveStudentId;
  const profile = useMemo(
    () => errorProfile(mistakes, selectedStudent),
    [mistakes, selectedStudent]
  );
  const plan = useMemo(() => fixPlan(profile, mistakes), [profile, mistakes]);

  if (scoped.isScoped && !scoped.scopedId) {
    return <NoLinkedStudent who={scoped.role === 'parent' ? 'child' : 'student'} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-paper">Fix Plan</h1>
          <p className="mt-1 text-sm text-mist">
            The topics that cost the most marks, in order — each with a concrete drill. Recovery is
            estimated at 70%: a fix never recovers everything.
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Marks lost"
          value={profile.totalMarksLost}
          sub={`${studentName(selectedStudent)} · ${profile.totalMistakes} mistakes`}
          icon={Target}
          accent="text-bright"
        />
        <StatCard
          label="Recoverable (70%)"
          value={plan.totalRecoverable}
          sub="Across the top 4 topics in this plan"
          icon={ListChecks}
          accent="text-mint"
        />
        <StatCard
          label="Plan length"
          value="2 weeks"
          sub={`${plan.steps[0]?.sessionsPerWeek ?? 2}–3 sessions per week per topic`}
          icon={CalendarCheck}
          accent="text-emerald"
        />
      </div>

      <div className="space-y-4">
        {plan.steps.map((step) => (
          <Panel key={step.rank} className="panel-corners">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="label">Step {step.rank}</p>
                <h2 className="font-display mt-1 text-lg font-bold text-paper">{step.focus}</h2>
                <p className="mt-1 text-sm text-mist">
                  {step.mistakes} mistakes · {step.marksLost} marks lost ·{' '}
                  <span className="text-paper">
                    <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-bright" aria-hidden="true" />~{step.estimatedRecovery} marks recoverable
                  </span>
                </p>
              </div>
              <TypeBadge type={step.errorType} />
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <div className="rounded-xl bg-bright/5 p-3 ring-1 ring-bright/10">
                <p className="label mb-1">What to do</p>
                <p className="text-sm text-mist">{step.action}</p>
              </div>
              <div className="rounded-xl bg-bright/5 p-3 ring-1 ring-bright/10">
                <p className="label mb-1">The drill</p>
                <p className="text-sm text-mist">{step.drill}</p>
              </div>
            </div>
            <p className="mt-3 font-mono text-xs text-paper">
              {step.sessionsPerWeek} sessions/week · {step.weeks} weeks · re-test the topic in the
              next test
            </p>
          </Panel>
        ))}
      </div>

      <Panel
        title="How this plan was built"
        subtitle="No hand-written advice — it is derived from the log."
      >
        <ol className="list-decimal space-y-1 pl-5 text-sm text-mist">
          <li>Rank {studentName(selectedStudent)}&apos;s topics by marks lost.</li>
          <li>Take the top 4 topics.</li>
          <li>
            For each topic, find its dominant error type from the log and attach that type&apos;s
            drill.
          </li>
          <li>Estimate recovery at 70% of the marks lost on that topic.</li>
        </ol>
      </Panel>
    </div>
  );
}

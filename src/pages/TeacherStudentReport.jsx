/**
 * @file Teacher — Student Report.
 *
 * One student's report for the teacher's own students: profile, top
 * errors, trend across tests, fix plan and per-type simulations, plus
 * the student's rank against the class. Every number comes from the
 * engine over the real log. A student outside the teacher's class
 * shows a "not your student" error instead of a report — enforced by
 * studentReportData, and by RLS in connected mode. Guarded by
 * TeacherGate (teacherRoutes.js).
 */
import { useMemo, useState } from 'react';
import { FileText, Medal, Target } from 'lucide-react';
import { ERROR_TYPE_LABELS } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { Panel, StatCard, StudentSelect, TypeBadge } from '../components/ui.jsx';
import { studentReportData } from '../services/teacher.js';
import { emptyTaxonomy } from '../services/store.js';

/**
 * @param {Object} props
 * @param {string} [props.studentId] a specific student to report on;
 *   defaults to the selected student. A student outside the teacher's
 *   class shows a "not your student" error instead of the report.
 */
export default function TeacherStudentReportPage({ studentId: propStudentId }) {
  const { mistakes, students, tests, selectedStudent } = useApp();
  const { user } = useAuth();
  const teacherId = user?.id ?? '';
  const [picked, setPicked] = useState(propStudentId ?? selectedStudent);

  const report = useMemo(() => {
    try {
      return {
        data: studentReportData(
          {
            students,
            tests,
            mistakes,
            customTaxonomy: emptyTaxonomy(),
            ownMistakeIds: []
          },
          picked,
          teacherId
        ),
        error: ''
      };
    } catch (err) {
      return {
        data: null,
        error: err instanceof Error ? err.message : 'Could not build the report.'
      };
    }
  }, [mistakes, students, tests, picked, teacherId]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-paper">Student Report</h1>
          <p className="mt-1 text-sm text-mist">
            One student&apos;s full picture — profile, fix plan and what-if simulation.
          </p>
        </div>
        <div className="w-64">
          <StudentSelect value={picked} onChange={setPicked} students={students} />
        </div>
      </div>

      {report.error || !report.data ? (
        <Panel title="Not your student">
          <p className="text-sm text-mist">
            {report.error || 'This student is not in your class.'}
          </p>
          <p className="mt-2 text-sm text-mist">
            Teachers only see reports for students in their own class. Pick one of your students
            above.
          </p>
        </Panel>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Student"
              value={report.data.student.name}
              sub={`${report.data.student.grade} · ${report.data.student.id}`}
              icon={FileText}
              accent="text-bright"
            />
            <StatCard
              label="Mistakes"
              value={report.data.profile.totalMistakes}
              sub={`Top error: ${ERROR_TYPE_LABELS[report.data.profile.topType] ?? report.data.profile.topType}`}
              accent="text-mint"
            />
            <StatCard
              label="Marks lost"
              value={report.data.profile.totalMarksLost}
              sub={`${report.data.profile.avgMarksLostPerMistake} per mistake`}
              icon={Target}
              accent="text-emerald"
            />
            <StatCard
              label="Rank (marks lost)"
              value={`${report.data.compare.rank} / ${report.data.compare.totalStudents}`}
              sub={`Class average: ${report.data.compare.classAvgMarksLost} marks lost`}
              icon={Medal}
              accent="text-bright"
            />
          </div>

          <Panel
            title="Top errors"
            subtitle="Error types by marks lost, with the costliest topics."
          >
            <div className="mb-4 flex flex-wrap gap-2">
              {Object.entries(report.data.profile.byType)
                .sort((a, b) => b[1].marksLost - a[1].marksLost)
                .map(([type, row]) => (
                  <span
                    key={type}
                    className="inline-flex items-center gap-2 rounded-full bg-bright/10 px-3 py-1 text-xs text-mist ring-1 ring-bright/20"
                  >
                    <TypeBadge type={type} />
                    {row.count} mistakes · {row.marksLost} marks
                  </span>
                ))}
            </div>
            {report.data.profile.byTopic.slice(0, 3).map((t) => (
              <p key={`${t.subject} :: ${t.topic}`} className="mb-1 text-sm text-mist">
                {t.topic} ({t.subject}) — {t.count} mistakes, {t.marksLost} marks lost
              </p>
            ))}
          </Panel>

          <Panel
            title="Fix plan"
            subtitle={`Top ${report.data.plan.steps.length} topics, in order. Recovery is estimated at 70%.`}
          >
            {report.data.plan.steps.length === 0 ? (
              <p className="text-sm text-mist">No mistakes logged — nothing to fix yet.</p>
            ) : (
              <ol className="space-y-3">
                {report.data.plan.steps.map((step) => (
                  <li key={step.rank} className="rounded-xl border border-bright/15 bg-bg-2/60 p-4">
                    <p className="text-sm font-medium text-paper">
                      Step {step.rank}: {step.focus} — ~{step.estimatedRecovery} marks recoverable
                    </p>
                    <p className="mt-1 text-sm text-mist">{step.action}</p>
                    <p className="mt-1 text-sm text-mist">{step.drill}</p>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-3 text-sm text-paper">
              <span className="text-paper">Total recoverable:</span>{' '}
              {report.data.plan.totalRecoverable} marks.
            </p>
          </Panel>

          <Panel
            title="What if this student fixes one error type?"
            subtitle="Simulation at 70% recovery — a what-if model, not a prediction. Total possible: 1200 marks."
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs uppercase tracking-wide text-mist">
                    <th className="py-2">Error type</th>
                    <th className="py-2">Marks lost</th>
                    <th className="py-2">Recoverable</th>
                    <th className="py-2">Score now → after</th>
                  </tr>
                </thead>
                <tbody>
                  {report.data.simulations.map((sim) => (
                    <tr key={sim.errorType} className="border-t border-bright/15 hover:bg-bright/5">
                      <td className="py-2 font-medium text-paper">
                        {ERROR_TYPE_LABELS[sim.errorType] ?? sim.errorType}
                      </td>
                      <td className="py-2 font-mono text-paper">{sim.marksLostOfType}</td>
                      <td className="py-2 font-mono text-paper">{sim.recoverable}</td>
                      <td className="py-2 font-mono text-paper">
                        {sim.currentScore} → {sim.projectedScore}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

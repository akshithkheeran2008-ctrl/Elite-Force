import { useMemo, useState } from 'react';
import { FlaskConical, TrendingUp } from 'lucide-react';
import { ERROR_TYPES, ERROR_TYPE_LABELS, STUDENTS, studentName, testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { simulateAllTypes, simulateFix, TOTAL_POSSIBLE_MARKS } from '../services/index.js';
import { FilterSelect, Panel, StatCard, StudentSelect } from '../components/ui.jsx';

const FIX_RATES = [
  { value: '0.5', label: '50% fixed' },
  { value: '0.7', label: '70% fixed (default)' },
  { value: '0.9', label: '90% fixed' }
];

export default function SimulationPage() {
  const { mistakes, selectedStudent, setSelectedStudent } = useApp();
  const [errorType, setErrorType] = useState('conceptual');
  const [fixRate, setFixRate] = useState('0.7');
  const sim = useMemo(
    () => simulateFix(mistakes, selectedStudent, errorType, Number(fixRate)),
    [mistakes, selectedStudent, errorType, fixRate]
  );
  const all = useMemo(
    () => simulateAllTypes(mistakes, selectedStudent, Number(fixRate)),
    [mistakes, selectedStudent, fixRate]
  );
  const maxLost = Math.max(...sim.perTest.map((t) => t.marksLost), 1);
  // Best fix for this student, derived from the live log — never a hardcoded
  // name, score, or recovery figure.
  const bestFix = [...all].sort((a, b) => b.recoverable - a.recoverable)[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#211922]">Simulation</h1>
          <p className="mt-1 text-sm text-[rgba(33,25,34,0.6)]">
            What if {studentName(selectedStudent)} fixes one error type? A what-if model, not a
            prediction — fixing a type recovers the chosen share of the marks it cost. Projected
            scores below are estimates, never measured scores.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="w-64">
            <StudentSelect
              value={selectedStudent}
              onChange={setSelectedStudent}
              students={STUDENTS}
            />
          </div>
          <div className="w-48">
            <FilterSelect
              label="Error type to fix"
              value={errorType}
              onChange={setErrorType}
              options={ERROR_TYPES.map((t) => ({ value: t, label: ERROR_TYPE_LABELS[t] }))}
            />
          </div>
          <div className="w-44">
            <FilterSelect
              label="Fix rate"
              value={fixRate}
              onChange={setFixRate}
              options={FIX_RATES}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Marks lost now"
          value={sim.currentMarksLost}
          sub={`Score ${sim.currentScore} / 1200 (${sim.currentScorePct}%)`}
          icon={FlaskConical}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label={`${ERROR_TYPE_LABELS[errorType]} marks`}
          value={sim.marksLostOfType}
          sub={`${sim.mistakesOfType} mistakes of this type`}
          icon={FlaskConical}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Marks recovered"
          value={sim.recoverable}
          sub={`At ${Math.round(sim.fixRate * 100)}% fix rate`}
          icon={TrendingUp}
          accent="text-[rgba(33,25,34,0.6)]"
        />
        <StatCard
          label="Projected score (estimate)"
          value={sim.projectedScore}
          sub={`${sim.projectedScorePct}% · ${sim.projectedMarksLost} marks lost after the fix — estimate`}
          icon={TrendingUp}
          accent="text-[rgba(33,25,34,0.6)]"
        />
      </div>

      <Panel
        title="Assumptions behind the estimate"
        subtitle="Read this before trusting any projected score."
      >
        <ul className="list-disc space-y-1 pl-5 text-sm text-[rgba(33,25,34,0.6)]">
          <li>
            Fix rate {Math.round(sim.fixRate * 100)}%: fixing an error type recovers that share of
            the marks it cost — a fix never recovers everything.
          </li>
          <li>
            Only the marks lost to the chosen error type are recoverable; marks lost to other error
            types are unchanged.
          </li>
          <li>Assumes no new mistakes are made.</li>
          <li>
            Based only on recorded mistakes ({mistakes.length} in the log for the class; the
            projection above uses {studentName(selectedStudent)}
            &apos;s recorded mistakes only).
          </li>
          <li>
            Projected scores are ESTIMATES from this what-if model, not measured scores and not a
            prediction of a future test result.
          </li>
        </ul>
      </Panel>

      <Panel
        title="Projected marks lost per test"
        subtitle="Recovery is spread across tests in proportion to each test's share of the marks lost."
      >
        {sim.perTest.map((t) => (
          <div key={t.testId} className="mb-3">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="text-sm text-[rgba(33,25,34,0.6)]">{testName(t.testId)}</span>
              <span className="font-mono text-xs text-[rgba(33,25,34,0.6)]">
                {t.marksLost} → {t.projectedMarksLost} marks lost
              </span>
            </div>
            <div className="relative h-2 overflow-hidden rounded-full bg-[#EFEFEF]">
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-[#B42318]/60"
                style={{ width: `${(t.marksLost / maxLost) * 100}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-[#211922]"
                style={{ width: `${(t.projectedMarksLost / maxLost) * 100}%` }}
              />
            </div>
          </div>
        ))}
        <p className="text-xs text-[rgba(33,25,34,0.6)]">
          Red = now, dark = after fixing {ERROR_TYPE_LABELS[errorType].toLowerCase()}. Projected
          marks lost are estimates under the assumptions above.
        </p>
      </Panel>

      <Panel
        title="Fix each error type — side by side"
        subtitle={`At ${Math.round(Number(fixRate) * 100)}% fix rate, for ${studentName(selectedStudent)}.`}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-[rgba(33,25,34,0.6)]">
                <th className="py-2">Error type</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">Recoverable</th>
                <th className="py-2">Projected score (estimate)</th>
              </tr>
            </thead>
            <tbody>
              {all.map((row) => (
                <tr key={row.errorType} className="border-t border-[#EFEFEF]">
                  <td className="py-2 font-medium text-[#211922]">
                    {ERROR_TYPE_LABELS[row.errorType]}
                  </td>
                  <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{row.mistakesOfType}</td>
                  <td className="py-2 font-mono text-[rgba(33,25,34,0.6)]">{row.marksLostOfType}</td>
                  <td className="py-2 font-mono text-[#211922]"><span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-[#211922]" aria-hidden="true" />{row.recoverable}</td>
                  <td className="py-2 font-mono text-[#211922]">{row.projectedScore}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {bestFix && bestFix.recoverable > 0 ? (
          <p className="mt-3 text-sm text-[rgba(33,25,34,0.6)]">
            For {studentName(selectedStudent)}, fixing{' '}
            {ERROR_TYPE_LABELS[bestFix.errorType].toLowerCase()} errors is worth the most:{' '}
            {bestFix.recoverable} marks back at {Math.round(bestFix.fixRate * 100)}%, taking the
            score from {bestFix.currentScore} to {bestFix.projectedScore} out of{' '}
            {TOTAL_POSSIBLE_MARKS} — an estimate, not a measured score.
          </p>
        ) : (
          <p className="mt-3 text-sm text-[rgba(33,25,34,0.6)]">
            {studentName(selectedStudent)} has no recoverable marks at this fix rate in the recorded
            log.
          </p>
        )}
      </Panel>
    </div>
  );
}

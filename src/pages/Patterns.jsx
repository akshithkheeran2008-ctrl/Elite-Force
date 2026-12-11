import { useMemo } from 'react';
import { Flag, Repeat, TrendingUp } from 'lucide-react';
import { ERROR_TYPES, ERROR_TYPE_LABELS, studentName, testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { BarRow, Panel, StatCard, TypeBadge } from '../components/ui.jsx';

/** A flagged pattern: one student's top error type is >=50% of their mistakes. */
function flaggedPatterns(profiles) {
  return profiles
    .filter((p) => p.topTypeSharePct >= 50 && p.byType[p.topType].count >= 8)
    .map((p) => ({
      studentId: p.studentId,
      type: p.topType,
      count: p.byType[p.topType].count,
      sharePct: p.topTypeSharePct,
      marksLost: p.topTypeMarksLost,
      topic: p.byTopic[0]?.topic ?? '—'
    }));
}

export default function PatternsPage() {
  const { mistakes, classProfile, trend, profiles } = useApp();
  const flagged = useMemo(() => flaggedPatterns(profiles), [profiles]);
  const maxTopicMarks = Math.max(...classProfile.byTopic.map((t) => t.marksLost), 1);
  const maxTestMarks = Math.max(...trend.map((t) => t.marksLost), 1);
  const totalByType = Object.values(classProfile.byType).reduce((s, r) => s + r.count, 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Patterns &amp; Trends</h1>
        <p className="mt-1 text-sm text-slate-400">
          Class-wide patterns: which errors repeat, which topics keep costing marks, and whether
          things are improving test by test.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Dominant error type"
          value={ERROR_TYPE_LABELS[classProfile.topType]}
          sub={`${classProfile.topTypeMarksLost} of ${classProfile.totalMarksLost} marks lost`}
          icon={Flag}
          accent="text-rose-300"
        />
        <StatCard
          label="Repeat topics (class)"
          value={classProfile.repeatTopics.length}
          sub="Topics wrong 3+ times across the class"
          icon={Repeat}
          accent="text-violet-300"
        />
        <StatCard
          label="Flagged patterns"
          value={flagged.length}
          sub="Students whose top error is ≥50% of their mistakes"
          icon={TrendingUp}
          accent="text-amber-300"
        />
      </div>

      <Panel
        title="Flagged patterns"
        subtitle="Computed live: a student is flagged when one error type is at least half of all their mistakes."
      >
        {flagged.length === 0 ? (
          <p className="text-sm text-slate-400">No student currently meets the flag threshold.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {flagged.map((f) => (
              <div key={f.studentId} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-white">{studentName(f.studentId)}</p>
                  <TypeBadge type={f.type} />
                </div>
                <p className="mt-2 text-sm text-slate-300">
                  {f.count} {ERROR_TYPE_LABELS[f.type].toLowerCase()} mistakes — {f.sharePct}% of
                  their mistakes, {f.marksLost} marks lost. Concentrated in {f.topic}.
                </p>
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Error-type mix (class)" subtitle={`${totalByType} mistakes in total.`}>
          {ERROR_TYPES.map((t) => (
            <BarRow
              key={t}
              label={ERROR_TYPE_LABELS[t]}
              value={classProfile.byType[t].count}
              max={Math.max(...Object.values(classProfile.byType).map((r) => r.count), 1)}
              display={`${classProfile.byType[t].count} mistakes · ${classProfile.byType[t].marksLost} marks · ${classProfile.byType[t].sharePct}%`}
              barClass={
                t === 'conceptual'
                  ? 'bg-rose-400'
                  : t === 'careless'
                    ? 'bg-amber-400'
                    : t === 'time-pressure'
                      ? 'bg-cyan-400'
                      : 'bg-violet-400'
              }
            />
          ))}
        </Panel>
        <Panel title="Trend by test" subtitle="Marks lost per test, whole class.">
          {trend.map((t) => (
            <BarRow
              key={t.testId}
              label={testName(t.testId)}
              value={t.marksLost}
              max={maxTestMarks}
              display={`${t.count} mistakes · ${t.marksLost} marks`}
            />
          ))}
        </Panel>
      </div>

      <Panel title="Costliest topics (class)" subtitle="Topics ranked by marks lost.">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2">Topic</th>
                <th className="py-2">Subject</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">Share of class marks</th>
              </tr>
            </thead>
            <tbody>
              {classProfile.byTopic.slice(0, 10).map((row) => (
                <tr key={`${row.subject}-${row.topic}`} className="border-t border-white/5">
                  <td className="py-2 font-medium text-slate-100">{row.topic}</td>
                  <td className="py-2 text-slate-300">{row.subject}</td>
                  <td className="py-2 font-mono text-slate-300">{row.count}</td>
                  <td className="py-2 font-mono text-rose-300">{row.marksLost}</td>
                  <td className="py-2">
                    <span className="font-mono text-xs text-slate-400">
                      {Math.round(
                        (row.marksLost / Math.max(classProfile.totalMarksLost, 1)) * 1000
                      ) / 10}
                      %{` (max ${maxTopicMarks})`}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {mistakes.length} mistakes analysed. Algebra alone costs{' '}
          {classProfile.byTopic[0]?.marksLost} marks — most of it Aarav Sharma&apos;s conceptual
          errors and Diya Patel&apos;s rushed sign slips.
        </p>
      </Panel>
    </div>
  );
}

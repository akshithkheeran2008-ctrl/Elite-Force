/**
 * @file Teacher — Class Analytics.
 *
 * Class performance from real aggregates only: per-subject, per-type
 * and per-topic totals, class averages, the trend across tests, the
 * common learning gaps, and teaching recommendations. The
 * recommendations are fixed rules over the aggregates, labelled as
 * derived from class data — never presented as AI. Guarded by
 * TeacherGate (teacherRoutes.js).
 */
import { useMemo } from 'react';
import { BarChart3, Target, TrendingUp, Users } from 'lucide-react';
import { testName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { BarRow, Panel, StatCard, TypeBadge } from '../components/ui.jsx';
import { classAggregates } from '../services/teacher.js';
import { emptyTaxonomy } from '../services/store.js';

export default function TeacherAnalyticsPage() {
  const { mistakes, students, tests } = useApp();
  const agg = useMemo(
    () =>
      classAggregates({
        students,
        tests,
        mistakes,
        customTaxonomy: emptyTaxonomy(),
        ownMistakeIds: []
      }),
    [mistakes, students, tests]
  );
  const maxSubject = Math.max(...agg.bySubject.map((r) => r.marksLost), 1);
  const maxType = Math.max(...agg.byType.map((r) => r.marksLost), 1);
  const maxTopic = Math.max(...agg.byTopic.slice(0, 5).map((r) => r.marksLost), 1);
  const maxTrend = Math.max(...agg.trend.map((t) => t.marksLost), 1);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-paper">Class Analytics</h1>
        <p className="mt-1 text-sm text-mist">
          Every number below is counted from the mistake log — no estimates, no AI verdicts.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Students" value={agg.totalStudents} icon={Users} accent="text-bright" />
        <StatCard label="Mistakes logged" value={agg.totalMistakes} icon={BarChart3} accent="text-mint" />
        <StatCard
          label="Marks lost"
          value={agg.totalMarksLost}
          icon={Target}
          accent="text-emerald"
        />
        <StatCard
          label="Avg marks lost / student"
          value={agg.avgMarksLostPerStudent}
          icon={TrendingUp}
          accent="text-bright"
          sub={`${agg.avgMistakesPerStudent} mistakes per student`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Marks lost by subject" subtitle="Counted from the log.">
          {agg.bySubject.length === 0 ? (
            <p className="text-sm text-mist">No mistakes logged yet.</p>
          ) : (
            agg.bySubject.map((r) => (
              <BarRow
                key={r.subject}
                label={r.subject}
                value={r.marksLost}
                max={maxSubject}
                display={`${r.marksLost} marks · ${r.count} mistakes`}
              />
            ))
          )}
        </Panel>

        <Panel title="Mistakes by error type" subtitle="Counted from the log.">
          {agg.byType.map((r) => (
            <div key={r.type} className="mb-3">
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <span className="flex items-center gap-2 text-sm text-mist">
                  {r.label} <TypeBadge type={r.type} />
                </span>
                <span className="font-mono text-xs text-paper">
                  {r.count} mistakes · {r.marksLost} marks ({r.sharePct}%)
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-bright/10">
                <div
                  className={`h-full rounded-full ${
                    r.type === 'conceptual'
                      ? 'bg-error-conceptual'
                      : r.type === 'careless'
                        ? 'bg-error-careless'
                        : r.type === 'time-pressure'
                          ? 'bg-error-time'
                          : 'bg-error-misreading'
                  }`}
                  style={{ width: `${(r.marksLost / maxType) * 100}%` }}
                />
              </div>
            </div>
          ))}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Costliest topics" subtitle="Top 5 by marks lost.">
          {agg.byTopic.length === 0 ? (
            <p className="text-sm text-mist">No mistakes logged yet.</p>
          ) : (
            agg.byTopic
              .slice(0, 5)
              .map((r) => (
                <BarRow
                  key={`${r.subject} :: ${r.topic}`}
                  label={`${r.topic} (${r.subject})`}
                  value={r.marksLost}
                  max={maxTopic}
                  display={`${r.marksLost} marks · ${r.count} mistakes`}
                />
              ))
          )}
        </Panel>

        <Panel title="Trend across tests" subtitle="Marks lost per test, earliest first.">
          {agg.trend.length === 0 ? (
            <p className="text-sm text-mist">No mistakes logged yet.</p>
          ) : (
            agg.trend.map((t) => (
              <BarRow
                key={t.testId}
                label={`${testName(t.testId)} (${t.testId})`}
                value={t.marksLost}
                max={maxTrend}
                display={`${t.marksLost} marks · ${t.count} mistakes`}
              />
            ))
          )}
        </Panel>
      </div>

      <Panel
        title="Common learning gaps"
        subtitle="The biggest gaps in the log, biggest first — error type, topics and subject."
      >
        {agg.gaps.length === 0 ? (
          <p className="text-sm text-mist">No gaps found — no marks lost in the log.</p>
        ) : (
          <ul className="space-y-3">
            {agg.gaps.map((g) => (
              <li key={`${g.kind}:${g.label}`} className="rounded-xl border border-bright/15 bg-bg-2/60 p-4">
                <p className="text-sm font-medium text-paper">
                  {g.label} — {g.count} mistakes, {g.marksLost} marks lost
                </p>
                <p className="mt-1 text-xs text-mist">
                  {g.kind === 'type' ? 'Error type' : g.kind === 'topic' ? 'Topic' : 'Subject'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="Teaching recommendations — from class data"
        subtitle="Fixed rules over the tables above, with the numbers attached so you can check them. Not AI: nothing here is generated, predicted or guessed."
      >
        {agg.recommendations.length === 0 ? (
          <p className="text-sm text-mist">No recommendations — no marks lost in the log.</p>
        ) : (
          <ol className="list-decimal space-y-2 pl-5 text-sm text-mist">
            {agg.recommendations.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

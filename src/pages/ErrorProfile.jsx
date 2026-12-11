import { useMemo } from 'react';
import { AlertTriangle, Repeat, Target, TrendingDown } from 'lucide-react';
import { ERROR_TYPES, ERROR_TYPE_LABELS, STUDENTS, studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { errorProfile } from '../services/index.js';
import { BarRow, Panel, StatCard, StudentSelect, TypeBadge } from '../components/ui.jsx';

export default function ErrorProfilePage() {
  const { mistakes, selectedStudent, setSelectedStudent } = useApp();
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Error Profile</h1>
          <p className="mt-1 text-sm text-slate-400">
            One student's whole failure pattern: what they get wrong, where, and how often it
            repeats.
          </p>
        </div>
        <div className="w-64">
          <StudentSelect
            value={selectedStudent}
            onChange={setSelectedStudent}
            students={STUDENTS}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Mistakes"
          value={profile.totalMistakes}
          sub={`${studentName(selectedStudent)} · 5 tests`}
          icon={Target}
        />
        <StatCard
          label="Marks lost"
          value={profile.totalMarksLost}
          sub={`${profile.avgMarksLostPerMistake} per mistake on average`}
          icon={TrendingDown}
          accent="text-rose-300"
        />
        <StatCard
          label="Top error type"
          value={ERROR_TYPE_LABELS[profile.topType]}
          sub={`${profile.topTypeMarksLost} marks · ${profile.topTypeSharePct}% of mistakes`}
          icon={AlertTriangle}
          accent="text-rose-300"
        />
        <StatCard
          label="Repeat topics"
          value={profile.repeatTopics.length}
          sub="Topics wrong 3+ times"
          icon={Repeat}
          accent="text-violet-300"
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
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2">Topic</th>
                <th className="py-2">Subject</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">Repeat?</th>
              </tr>
            </thead>
            <tbody>
              {profile.byTopic.map((row) => (
                <tr key={`${row.subject}-${row.topic}`} className="border-t border-white/5">
                  <td className="py-2 font-medium text-slate-100">{row.topic}</td>
                  <td className="py-2 text-slate-300">{row.subject}</td>
                  <td className="py-2 font-mono text-slate-300">{row.count}</td>
                  <td className="py-2 font-mono text-rose-300">{row.marksLost}</td>
                  <td className="py-2">
                    {row.count >= 3 ? (
                      <span className="rounded-full bg-violet-500/15 px-2.5 py-0.5 text-xs font-semibold text-violet-300 ring-1 ring-violet-400/40">
                        Repeat ×{row.count}
                      </span>
                    ) : (
                      <span className="text-slate-500">—</span>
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
        <p className="mt-2 text-xs text-slate-500">
          Top topic overall: {profile.byTopic[0]?.topic} — {profile.byTopic[0]?.count} mistakes,{' '}
          {profile.byTopic[0]?.marksLost} marks lost (max topic bar: {maxTopicMarks} marks).
        </p>
      </Panel>

      <Panel
        title={`${studentName(selectedStudent)} — every mistake`}
        subtitle="Newest test first."
      >
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-[#0b1026]">
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2">Test</th>
                <th className="py-2">Subject / Topic</th>
                <th className="py-2">Type</th>
                <th className="py-2">Marks</th>
                <th className="py-2">Time</th>
                <th className="py-2">What happened</th>
              </tr>
            </thead>
            <tbody>
              {[...mine].reverse().map((m) => (
                <tr key={m.id} className="border-t border-white/5">
                  <td className="py-2 font-mono text-xs text-slate-400">{m.testId}</td>
                  <td className="py-2 text-slate-300">
                    {m.subject} / {m.topic}
                  </td>
                  <td className="py-2">
                    <TypeBadge type={m.type} />
                  </td>
                  <td className="py-2 font-mono text-rose-300">{m.marksLost}</td>
                  <td className="py-2 font-mono text-xs text-slate-400">
                    {m.timeTakenSec}s / {m.timeAllocatedSec}s
                  </td>
                  <td className="py-2 text-slate-400">{m.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

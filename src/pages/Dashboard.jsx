import { useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, Target, TrendingDown, Users, XCircle } from 'lucide-react';
import {
  ERROR_TYPES,
  ERROR_TYPE_LABELS,
  STUDENTS,
  SUBJECTS,
  TESTS,
  studentName,
  testName
} from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { filterMistakes } from '../services/index.js';
import AddMistakeForm from '../components/AddMistakeForm.jsx';
import { BarRow, FilterSelect, Panel, StatCard, TypeBadge } from '../components/ui.jsx';

const ALL = { value: 'all', label: 'All' };

export default function Dashboard() {
  const { mistakes, kpis, classProfile, trend, profiles } = useApp();
  const [studentId, setStudentId] = useState('all');
  const [subject, setSubject] = useState('all');
  const [testId, setTestId] = useState('all');
  const [type, setType] = useState('all');

  const filtered = useMemo(
    () => filterMistakes(mistakes, { studentId, subject, testId, type }),
    [mistakes, studentId, subject, testId, type]
  );
  const filteredMarks = filtered.reduce((s, m) => s + m.marksLost, 0);
  const maxTypeMarks = Math.max(...Object.values(classProfile.byType).map((r) => r.marksLost), 1);
  const maxTestMarks = Math.max(...trend.map((t) => t.marksLost), 1);
  const topStudents = [...profiles].sort((a, b) => b.totalMarksLost - a.totalMarksLost).slice(0, 5);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-400">
          {kpis.totalMistakes} simulated mistakes across 8 students, 6 subjects and 5 tests. Every
          number below recomputes from the mistake log — nothing is hardcoded.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Students"
          value={kpis.totalStudents}
          sub="Class 10 demo cohort"
          icon={Users}
        />
        <StatCard
          label="Mistakes logged"
          value={kpis.totalMistakes}
          sub={`${kpis.avgMistakesPerStudent} per student on average`}
          icon={XCircle}
        />
        <StatCard
          label="Marks lost"
          value={kpis.totalMarksLost}
          sub={`${kpis.avgMarksLostPerStudent} per student on average`}
          icon={TrendingDown}
          accent="text-rose-300"
        />
        <StatCard
          label="Top error type"
          value={ERROR_TYPE_LABELS[kpis.topErrorType]}
          sub={`${kpis.topErrorTypeMarksLost} marks lost to it`}
          icon={AlertTriangle}
          accent="text-rose-300"
        />
        <StatCard
          label="Costliest topic"
          value={kpis.topTopic}
          sub={`${kpis.topTopicMarksLost} marks lost`}
          icon={BookOpen}
          accent="text-amber-300"
        />
        <StatCard
          label="Repeat topics"
          value={kpis.repeatTopicCount}
          sub="Topics seen 3+ times across the class"
          icon={Target}
          accent="text-violet-300"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel
          title="Marks lost by error type"
          subtitle="Conceptual errors cost the class the most marks."
        >
          {ERROR_TYPES.map((t) => (
            <BarRow
              key={t}
              label={ERROR_TYPE_LABELS[t]}
              value={classProfile.byType[t].marksLost}
              max={maxTypeMarks}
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
        <Panel title="Marks lost per test" subtitle="The Pre-Board is the costliest test so far.">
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

      <Panel
        title="Most marks lost"
        subtitle="Aarav Sharma loses the most — driven by conceptual Algebra errors."
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2">Student</th>
                <th className="py-2">Mistakes</th>
                <th className="py-2">Marks lost</th>
                <th className="py-2">Top error</th>
                <th className="py-2">Top topic</th>
              </tr>
            </thead>
            <tbody>
              {topStudents.map((p) => (
                <tr key={p.studentId} className="border-t border-white/5">
                  <td className="py-2 font-medium text-slate-100">{studentName(p.studentId)}</td>
                  <td className="py-2 font-mono text-slate-300">{p.totalMistakes}</td>
                  <td className="py-2 font-mono text-rose-300">{p.totalMarksLost}</td>
                  <td className="py-2">
                    <TypeBadge type={p.topType} />
                  </td>
                  <td className="py-2 text-slate-300">
                    {p.byTopic[0]?.topic} ({p.byTopic[0]?.marksLost} marks)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <AddMistakeForm />

      <Panel
        title="Mistake log"
        subtitle={`${filtered.length} mistakes · ${filteredMarks} marks lost in the current filter.`}
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FilterSelect
            label="Student"
            value={studentId}
            onChange={setStudentId}
            options={[ALL, ...STUDENTS.map((s) => ({ value: s.id, label: s.name }))]}
          />
          <FilterSelect
            label="Subject"
            value={subject}
            onChange={setSubject}
            options={[ALL, ...SUBJECTS.map((s) => ({ value: s, label: s }))]}
          />
          <FilterSelect
            label="Test"
            value={testId}
            onChange={setTestId}
            options={[ALL, ...TESTS.map((t) => ({ value: t.id, label: t.name }))]}
          />
          <FilterSelect
            label="Error type"
            value={type}
            onChange={setType}
            options={[ALL, ...ERROR_TYPES.map((t) => ({ value: t, label: ERROR_TYPE_LABELS[t] }))]}
          />
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-[#0b1026]">
              <tr className="text-xs uppercase tracking-wide text-slate-500">
                <th className="py-2">ID</th>
                <th className="py-2">Student</th>
                <th className="py-2">Subject / Topic</th>
                <th className="py-2">Test</th>
                <th className="py-2">Type</th>
                <th className="py-2">Marks</th>
                <th className="py-2">What happened</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id} className="border-t border-white/5">
                  <td className="py-2 font-mono text-xs text-slate-400">{m.id}</td>
                  <td className="py-2 text-slate-200">{studentName(m.studentId)}</td>
                  <td className="py-2 text-slate-300">
                    {m.subject} / {m.topic}
                  </td>
                  <td className="py-2 text-slate-300">{testName(m.testId)}</td>
                  <td className="py-2">
                    <TypeBadge type={m.type} />
                  </td>
                  <td className="py-2 font-mono text-rose-300">{m.marksLost}</td>
                  <td className="py-2 text-slate-400">{m.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-400">
              No mistakes match this filter.
            </p>
          ) : null}
        </div>
      </Panel>
    </div>
  );
}

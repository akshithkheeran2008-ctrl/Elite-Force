import { useMemo } from 'react';
import { ArrowDown, ArrowUp, Medal } from 'lucide-react';
import { ERROR_TYPE_LABELS, studentName } from '../data/index.js';
import { useApp } from '../context/AppContext.jsx';
import { compareStudent } from '../services/index.js';
import { Panel, StatCard, StudentSelect, TypeBadge } from '../components/ui.jsx';

export default function ComparePage() {
  const { mistakes, students, selectedStudent, setSelectedStudent } = useApp();
  const cmp = useMemo(
    () => compareStudent(mistakes, selectedStudent, students),
    [mistakes, selectedStudent, students]
  );
  const maxType = Math.max(...cmp.byType.map((r) => Math.max(r.student, r.classAvg)), 1);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-paper">Compare</h1>
          <p className="mt-1 text-sm text-mist">
            One student against the class average. Rank 1 means fewest marks lost — the best.
          </p>
        </div>
        <div className="w-64">
          <StudentSelect
            value={selectedStudent}
            onChange={setSelectedStudent}
            students={students}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Rank (marks lost)"
          value={`${cmp.rank} / ${cmp.totalStudents}`}
          sub={`${cmp.betterThan} classmate(s) lost fewer marks`}
          icon={Medal}
          accent="text-bright"
        />
        <StatCard
          label="Your mistakes"
          value={cmp.totalMistakes}
          sub={`Class average: ${cmp.classAvgMistakes}`}
          icon={ArrowUp}
          accent="text-mint"
        />
        <StatCard
          label="Your marks lost"
          value={cmp.totalMarksLost}
          sub={`Class average: ${cmp.classAvgMarksLost}`}
          icon={ArrowDown}
          accent="text-emerald"
        />
        <StatCard
          label="Gap vs class"
          value={`${cmp.totalMarksLost > cmp.classAvgMarksLost ? '+' : ''}${Math.round((cmp.totalMarksLost - cmp.classAvgMarksLost) * 10) / 10}`}
          sub="Marks lost above (+) or below (−) the class average"
          icon={ArrowUp}
          accent={cmp.totalMarksLost > cmp.classAvgMarksLost ? 'text-error-conceptual-soft' : 'text-paper'}
        />
      </div>

      <Panel
        title="Mistakes by error type — you vs class average"
        subtitle={`${studentName(selectedStudent)} in colour, class average in grey.`}
      >
        {cmp.byType.map((row) => (
          <div key={row.type} className="mb-4">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="flex items-center gap-2 text-sm text-mist">
                {ERROR_TYPE_LABELS[row.type]} <TypeBadge type={row.type} />
              </span>
              <span className="font-mono text-xs text-paper">
                you {row.student} ({row.studentMarksLost} marks) · class avg {row.classAvg} (
                {row.classAvgMarksLost} marks)
              </span>
            </div>
            <div className="space-y-1">
              <div className="h-2 overflow-hidden rounded-full bg-bright/10">
                <div
                  className={`h-full rounded-full ${
                    row.type === 'conceptual'
                      ? 'bg-error-conceptual'
                      : row.type === 'careless'
                        ? 'bg-error-careless'
                        : row.type === 'time-pressure'
                          ? 'bg-error-time'
                          : 'bg-error-misreading'
                  }`}
                  style={{ width: `${(row.student / maxType) * 100}%` }}
                />
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-bright/10">
                <div
                  className="h-full rounded-full bg-mist/50"
                  style={{ width: `${(row.classAvg / maxType) * 100}%` }}
                />
              </div>
            </div>
          </div>
        ))}
      </Panel>

      <Panel title="Marks lost by subject — you vs class average">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-mist">
                <th className="py-2">Subject</th>
                <th className="py-2">Your marks lost</th>
                <th className="py-2">Class average</th>
                <th className="py-2">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {cmp.bySubject.map((row) => (
                <tr key={row.subject} className="border-t border-bright/15 hover:bg-bright/5">
                  <td className="py-2 font-medium text-paper">{row.subject}</td>
                  <td className="py-2 font-mono text-paper">{row.studentMarksLost}</td>
                  <td className="py-2 font-mono text-paper">{row.classAvgMarksLost}</td>
                  <td className="py-2 text-sm">
                    {row.studentMarksLost > row.classAvgMarksLost ? (
                      <span className="text-error-conceptual-soft">Above average — fix first</span>
                    ) : row.studentMarksLost < row.classAvgMarksLost ? (
                      <span className="text-paper">Below average</span>
                    ) : (
                      <span className="text-mist">At average</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Reading this page"
        subtitle={`Averages are the mean across all ${students.length} students, recomputed from the log.`}
      >
        <p className="text-sm text-mist">
          {studentName(selectedStudent)} lost {cmp.totalMarksLost} marks against a class average of{' '}
          {cmp.classAvgMarksLost}, ranking {cmp.rank} of {cmp.totalStudents}. The bars above show
          where the gap comes from: any error type where the coloured bar runs past the grey one is a
          personal weakness, not a class-wide problem.
        </p>
      </Panel>
    </div>
  );
}

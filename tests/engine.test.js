import { describe, expect, it } from 'vitest';
import { MISTAKES, STUDENTS } from '../src/data/index.js';
import {
  analyseAll,
  appendAuditEntry,
  buildAuditLog,
  classifyMistake,
  classifyAll,
  compareStudent,
  errorProfile,
  filterMistakes,
  fixPlan,
  sha256,
  simulateFix,
  verifyChain
} from '../src/services/index.js';

function base(overrides = {}) {
  return {
    misread: false,
    knewConcept: true,
    rushed: false,
    slip: true,
    timeTakenSec: 120,
    timeAllocatedSec: 180,
    detail: 'test note',
    ...overrides
  };
}

describe('classifyMistake', () => {
  it('misreading wins over every other signal', () => {
    expect(classifyMistake(base({ misread: true, knewConcept: false, rushed: true })).type).toBe(
      'misreading'
    );
  });
  it('unknown concept is conceptual', () => {
    expect(classifyMistake(base({ knewConcept: false, slip: false })).type).toBe('conceptual');
  });
  it('rushed flag is time-pressure', () => {
    expect(classifyMistake(base({ rushed: true })).type).toBe('time-pressure');
  });
  it('finishing in <=35% of allocated time is time-pressure without the flag', () => {
    expect(classifyMistake(base({ timeTakenSec: 63 })).type).toBe('time-pressure');
    expect(classifyMistake(base({ timeTakenSec: 64 })).type).toBe('careless');
  });
  it('known concept, no rush, slip is careless', () => {
    expect(classifyMistake(base()).type).toBe('careless');
  });
  it('no signal at all is careless with medium confidence', () => {
    const v = classifyMistake(base({ slip: false }));
    expect(v.type).toBe('careless');
    expect(v.confidence).toBe('medium');
  });
  it('every verdict carries at least one reason', () => {
    for (const m of [
      base(),
      base({ misread: true }),
      base({ knewConcept: false }),
      base({ rushed: true })
    ]) {
      expect(classifyMistake(m).reasons.length).toBeGreaterThan(0);
    }
  });
  it('classifyAll fills in types without mutating the input', () => {
    const input = [{ ...base(), type: '' }];
    const out = classifyAll(input);
    expect(out[0].type).toBe('careless');
    expect(input[0].type).toBe('');
  });
});

describe('dataset', () => {
  it('has 8 students, 165 mistakes, all classified', () => {
    expect(STUDENTS.length).toBe(8);
    expect(MISTAKES.length).toBe(165);
    const classified = classifyAll(MISTAKES);
    expect(
      classified.every((m) =>
        ['conceptual', 'careless', 'time-pressure', 'misreading'].includes(m.type)
      )
    ).toBe(true);
  });
});

describe('errorProfile (worked example: Aarav Sharma, S01)', () => {
  const analysis = analyseAll(MISTAKES);
  const aarav = errorProfile(analysis.mistakes, 'S01');

  it('counts 30 mistakes and 73 marks lost', () => {
    expect(aarav.totalMistakes).toBe(30);
    expect(aarav.totalMarksLost).toBe(73);
  });
  it('top error is conceptual: 15 mistakes, 50%, 44 marks', () => {
    expect(aarav.topType).toBe('conceptual');
    expect(aarav.byType.conceptual.count).toBe(15);
    expect(aarav.byType.conceptual.sharePct).toBe(50);
    expect(aarav.byType.conceptual.marksLost).toBe(44);
  });
  it('top topic is Algebra: 11 mistakes, 33 marks', () => {
    expect(aarav.byTopic[0].topic).toBe('Algebra');
    expect(aarav.byTopic[0].count).toBe(11);
    expect(aarav.byTopic[0].marksLost).toBe(33);
  });
  it('flags repeat topics (3+ times)', () => {
    expect(aarav.repeatTopics.length).toBeGreaterThan(0);
    expect(aarav.repeatTopics.every((t) => t.count >= 3)).toBe(true);
  });
  it('per-test rows sum back to the totals', () => {
    expect(aarav.perTest.reduce((s, t) => s + t.count, 0)).toBe(30);
    expect(aarav.perTest.reduce((s, t) => s + t.marksLost, 0)).toBe(73);
  });
  it('Diya Patel (S02) is the time-pressure pattern: 19 mistakes, 63.3%, 36 marks', () => {
    const diya = errorProfile(analysis.mistakes, 'S02');
    expect(diya.topType).toBe('time-pressure');
    expect(diya.byType['time-pressure'].count).toBe(19);
    expect(diya.byType['time-pressure'].sharePct).toBe(63.3);
    expect(diya.byType['time-pressure'].marksLost).toBe(36);
  });
  it('class totals are 165 mistakes and 360 marks lost', () => {
    expect(analysis.kpis.totalMistakes).toBe(165);
    expect(analysis.kpis.totalMarksLost).toBe(360);
    expect(analysis.kpis.topErrorType).toBe('conceptual');
    expect(analysis.kpis.topTopic).toBe('Algebra');
  });
});

describe('fixPlan', () => {
  const analysis = analyseAll(MISTAKES);
  const plan = fixPlan(errorProfile(analysis.mistakes, 'S01'), analysis.mistakes);

  it('step 1 is Algebra, recovering 23.1 of 33 marks at 70%', () => {
    expect(plan.steps[0].focus).toBe('Algebra (Mathematics)');
    expect(plan.steps[0].errorType).toBe('conceptual');
    expect(plan.steps[0].estimatedRecovery).toBe(23.1);
  });
  it('has 4 steps, each with an action and a drill', () => {
    expect(plan.steps.length).toBe(4);
    for (const s of plan.steps) {
      expect(s.action.length).toBeGreaterThan(0);
      expect(s.drill.length).toBeGreaterThan(0);
    }
  });
  it('total recoverable is the sum of the steps', () => {
    const sum = Math.round(plan.steps.reduce((s, st) => s + st.estimatedRecovery, 0) * 10) / 10;
    expect(plan.totalRecoverable).toBe(sum);
  });
});

describe('compareStudent', () => {
  const analysis = analyseAll(MISTAKES);
  const cmp = compareStudent(analysis.mistakes, 'S01');

  it('ranks Aarav 8/8 with class average 45 marks lost', () => {
    expect(cmp.rank).toBe(8);
    expect(cmp.totalStudents).toBe(8);
    expect(cmp.classAvgMarksLost).toBe(45);
  });
  it('covers all 4 error types against the class average', () => {
    expect(cmp.byType.length).toBe(4);
    for (const row of cmp.byType) {
      expect(row.classAvg).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('simulateFix', () => {
  const analysis = analyseAll(MISTAKES);
  const sim = simulateFix(analysis.mistakes, 'S01', 'conceptual');

  it('recovers 30.8 marks: 73 -> 42.2 lost, score 1127 -> 1157.8', () => {
    expect(sim.recoverable).toBe(30.8);
    expect(sim.projectedMarksLost).toBe(42.2);
    expect(sim.currentScore).toBe(1127);
    expect(sim.projectedScore).toBe(1157.8);
  });
  it('per-test projections sum to the projected total', () => {
    const sum = Math.round(sim.perTest.reduce((s, t) => s + t.projectedMarksLost, 0) * 10) / 10;
    expect(Math.abs(sum - sim.projectedMarksLost)).toBeLessThan(0.2);
  });
  it('a 100% fix rate recovers all marks of that type', () => {
    const full = simulateFix(analysis.mistakes, 'S01', 'conceptual', 1);
    expect(full.recoverable).toBe(44);
    expect(full.projectedMarksLost).toBe(29);
  });
});

describe('filterMistakes', () => {
  const analysis = analyseAll(MISTAKES);

  it('filters on all four dimensions at once', () => {
    const rows = filterMistakes(analysis.mistakes, {
      studentId: 'S01',
      subject: 'Mathematics',
      testId: 'T1',
      type: 'conceptual'
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(
      rows.every(
        (m) =>
          m.studentId === 'S01' &&
          m.subject === 'Mathematics' &&
          m.testId === 'T1' &&
          m.type === 'conceptual'
      )
    ).toBe(true);
  });
  it("'all' means no filter", () => {
    expect(filterMistakes(analysis.mistakes, {}).length).toBe(165);
  });
});

describe('audit hash chain', () => {
  it("sha256('abc') matches the FIPS 180-4 vector", () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('the seed log verifies intact and tampering is detected', () => {
    const analysis = analyseAll(MISTAKES);
    expect(verifyChain(analysis.auditLog).intact).toBe(true);
    expect(analysis.auditLog.length).toBe(11);
    const tampered = analysis.auditLog.map((e) => ({ ...e }));
    tampered[2] = { ...tampered[2], action: 'Tampered action' };
    expect(verifyChain(tampered).intact).toBe(false);
  });
  it('appendAuditEntry links prevHash and does not mutate the input', () => {
    const log = buildAuditLog({ totalMistakes: 1, studentCount: 1 }, []);
    const next = appendAuditEntry(log, {
      actor: 'teacher',
      action: 'MISTAKE_LOGGED',
      details: 'x'
    });
    expect(next.length).toBe(log.length + 1);
    expect(log.length).toBe(3);
    expect(next[next.length - 1].prevHash).toBe(log[log.length - 1].hash);
    expect(verifyChain(next).intact).toBe(true);
  });
  it('analyseAll is deterministic', () => {
    const a = analyseAll(MISTAKES);
    const b = analyseAll(MISTAKES);
    expect(JSON.stringify(a.auditLog.map((e) => e.hash))).toBe(
      JSON.stringify(b.auditLog.map((e) => e.hash))
    );
    expect(JSON.stringify(a.mistakes.map((m) => m.type))).toBe(
      JSON.stringify(b.mistakes.map((m) => m.type))
    );
  });
});

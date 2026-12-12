import { describe, expect, it } from 'vitest';
import {
  canViewStudent,
  filterMistakesForRole,
  isParentRole,
  scopedStudentId,
  visibleStudentIds
} from '../src/services/access.js';

/**
 * Exhaustive role matrix for src/services/access.js.
 *
 * access.test.js covers the happy paths against the seeded class; this
 * file crosses every profile shape (student / parent / teacher / no
 * profile / unknown role / malformed profile) with every target kind
 * (own / other / assigned / unassigned / unknown / whole class) using a
 * small synthetic roster, so a regression in one cell cannot hide
 * behind the demo data.
 *
 * One behaviour is deliberately NOT asserted here because it looks
 * like a fail-open bug rather than a contract (reported to the
 * coordinator): a non-array `assignedIds` (e.g. a string) falls back
 * to the whole class for a teacher, instead of failing closed. The
 * documented contract is "array, or null/undefined for the whole demo
 * class", so only those inputs are pinned below. Likewise the exact
 * verbatim array for duplicate assigned ids is not pinned — only the
 * access outcome (who can be viewed) is.
 */

const ROSTER = [{ id: 'S01' }, { id: 'S02' }, { id: 'S03' }];
const ALL = ['S01', 'S02', 'S03'];

const student = { role: 'student', student_id: 'S01' };
const parent = { role: 'parent', student_id: 'S02' };
const teacher = { role: 'teacher', student_id: null };

/** Two mistakes per roster student, plus one for a non-roster id. */
const LOG = [
  { id: 'a1', studentId: 'S01' },
  { id: 'a2', studentId: 'S01' },
  { id: 'b1', studentId: 'S02' },
  { id: 'b2', studentId: 'S02' },
  { id: 'c1', studentId: 'S03' },
  { id: 'c2', studentId: 'S03' },
  { id: 'x1', studentId: 'S99' }
];
const idsOf = (rows) => rows.map((m) => m.id);

describe('scopedStudentId matrix', () => {
  it.each([
    ['student with own id', student, 'S01'],
    ['parent with linked child', parent, 'S02'],
    ['teacher is never scoped to one student', teacher, null],
    [
      'teacher with a student_id set is still unscoped',
      { role: 'teacher', student_id: 'S01' },
      null
    ],
    ['no profile (null)', null, null],
    ['no profile (undefined)', undefined, null],
    ['empty profile object', {}, null],
    ['missing role but an id present', { student_id: 'S01' }, null],
    ['unknown role with an id present', { role: 'admin', student_id: 'S01' }, null],
    ['role is case-sensitive (Student)', { role: 'Student', student_id: 'S01' }, null],
    ['role is case-sensitive (PARENT)', { role: 'PARENT', student_id: 'S02' }, null],
    ['empty-string role', { role: '', student_id: 'S01' }, null],
    ['numeric role', { role: 1, student_id: 'S01' }, null],
    ['student with missing student_id', { role: 'student' }, null],
    ['student with null student_id', { role: 'student', student_id: null }, null],
    ['student with empty-string student_id', { role: 'student', student_id: '' }, null],
    ['parent with empty-string student_id', { role: 'parent', student_id: '' }, null],
    ['student with numeric student_id', { role: 'student', student_id: 1 }, null],
    ['parent with numeric student_id', { role: 'parent', student_id: 2 }, null],
    ['student with object student_id', { role: 'student', student_id: { id: 'S01' } }, null],
    ['student with array student_id', { role: 'student', student_id: ['S01'] }, null],
    ['student id is returned verbatim (unknown id)', { role: 'student', student_id: 'S99' }, 'S99']
  ])('%s -> %s', (_label, profile, expected) => {
    expect(scopedStudentId(profile)).toBe(expected);
  });
});

describe('visibleStudentIds matrix (no assignment list)', () => {
  it.each([
    ['student sees only self', student, ['S01']],
    ['parent sees only linked child', parent, ['S02']],
    ['teacher sees the whole roster', teacher, ALL],
    [
      'teacher with a student_id still sees the whole roster',
      { role: 'teacher', student_id: 'S01' },
      ALL
    ],
    ['no profile sees nobody', null, []],
    ['undefined profile sees nobody', undefined, []],
    ['empty profile sees nobody', {}, []],
    ['missing role sees nobody', { student_id: 'S01' }, []],
    ['unknown role sees nobody', { role: 'admin', student_id: 'S01' }, []],
    ['case-mismatched role sees nobody', { role: 'Teacher' }, []],
    ['student not in roster sees nobody', { role: 'student', student_id: 'S99' }, []],
    ['parent whose child is not in roster sees nobody', { role: 'parent', student_id: 'S99' }, []],
    ['student with numeric id sees nobody', { role: 'student', student_id: 1 }, []],
    ['student with empty id sees nobody', { role: 'student', student_id: '' }, []],
    ['student with whitespace id sees nobody', { role: 'student', student_id: ' ' }, []],
    [
      'student with padded id does not match the roster',
      { role: 'student', student_id: ' S01' },
      []
    ]
  ])('%s', (_label, profile, expected) => {
    expect(visibleStudentIds(profile, ROSTER, null)).toEqual(expected);
    // undefined assignment list means the same as null.
    expect(visibleStudentIds(profile, ROSTER, undefined)).toEqual(expected);
  });
});

describe('visibleStudentIds with an assignment list', () => {
  it('teacher sees exactly the assigned ids', () => {
    expect(visibleStudentIds(teacher, ROSTER, ['S01', 'S03'])).toEqual(['S01', 'S03']);
    expect(visibleStudentIds(teacher, ROSTER, ['S02'])).toEqual(['S02']);
  });

  it('teacher with an empty assignment list sees nobody (not the class)', () => {
    expect(visibleStudentIds(teacher, ROSTER, [])).toEqual([]);
  });

  it('assignment list is ignored for students and parents', () => {
    // Even if an assignment list naming everyone is passed by mistake,
    // a student/parent stays scoped to their one id.
    expect(visibleStudentIds(student, ROSTER, ALL)).toEqual(['S01']);
    expect(visibleStudentIds(parent, ROSTER, ALL)).toEqual(['S02']);
    expect(visibleStudentIds(student, ROSTER, [])).toEqual(['S01']);
    expect(visibleStudentIds(parent, ROSTER, [])).toEqual(['S02']);
  });

  it('assignment list does not grant an unknown role anything', () => {
    expect(visibleStudentIds({ role: 'admin' }, ROSTER, ALL)).toEqual([]);
    expect(visibleStudentIds(null, ROSTER, ALL)).toEqual([]);
  });

  it('duplicate assigned ids do not widen or narrow access', () => {
    const visible = visibleStudentIds(teacher, ROSTER, ['S01', 'S01', 'S03']);
    expect(new Set(visible)).toEqual(new Set(['S01', 'S03']));
    expect(canViewStudent(teacher, 'S02', ROSTER, ['S01', 'S01'])).toBe(false);
  });

  it('unknown assigned ids do not grant access to roster students', () => {
    expect(canViewStudent(teacher, 'S01', ROSTER, ['S99'])).toBe(false);
    expect(canViewStudent(teacher, 'S02', ROSTER, ['S99', 'S98'])).toBe(false);
    // Assigned ids are intersected with the roster: a non-roster id in
    // the assignment list does not pull its mistake rows into view.
    expect(idsOf(filterMistakesForRole(LOG, teacher, ROSTER, ['S01', 'S99']))).toEqual([
      'a1',
      'a2'
    ]);
  });

  it('a malformed assignment list fails closed, never open to the class', () => {
    expect(visibleStudentIds(teacher, ROSTER, 'S01')).toEqual([]);
    expect(visibleStudentIds(teacher, ROSTER, 42)).toEqual([]);
    expect(visibleStudentIds(teacher, ROSTER, { 0: 'S01' })).toEqual([]);
    expect(canViewStudent(teacher, 'S01', ROSTER, 'S01')).toBe(false);
    // null/undefined keep the documented demo contract: whole class.
    expect(visibleStudentIds(teacher, ROSTER, null)).toEqual(ALL);
    expect(visibleStudentIds(teacher, ROSTER, undefined)).toEqual(ALL);
  });

  it('returns a copy: mutating the result does not mutate the input list', () => {
    const assigned = ['S01', 'S03'];
    const visible = visibleStudentIds(teacher, ROSTER, assigned);
    visible.push('S02');
    expect(assigned).toEqual(['S01', 'S03']);
  });
});

describe('visibleStudentIds roster shapes', () => {
  it('accepts a plain array of id strings', () => {
    expect(visibleStudentIds(teacher, ['S01', 'S02'], null)).toEqual(['S01', 'S02']);
    expect(visibleStudentIds(student, ['S01', 'S02'], null)).toEqual(['S01']);
    expect(visibleStudentIds(parent, ['S01'], null)).toEqual([]);
  });

  it('empty roster: nobody sees anybody, teacher included', () => {
    expect(visibleStudentIds(student, [], null)).toEqual([]);
    expect(visibleStudentIds(parent, [], null)).toEqual([]);
    expect(visibleStudentIds(teacher, [], null)).toEqual([]);
    expect(visibleStudentIds(teacher, [], undefined)).toEqual([]);
  });

  it('missing roster behaves like an empty roster without an assignment list', () => {
    for (const roster of [null, undefined, 'S01', 42, {}]) {
      expect(visibleStudentIds(student, roster, null)).toEqual([]);
      expect(visibleStudentIds(parent, roster, null)).toEqual([]);
      expect(visibleStudentIds(teacher, roster, null)).toEqual([]);
    }
  });

  it('malformed roster entries are skipped, valid ones kept in order', () => {
    const messy = [null, undefined, '', {}, { id: 1 }, { id: '' }, 'S02', { id: 'S01' }, 7];
    expect(visibleStudentIds(teacher, messy, null)).toEqual(['S02', 'S01']);
    expect(visibleStudentIds(student, messy, null)).toEqual(['S01']);
    expect(visibleStudentIds(parent, messy, null)).toEqual(['S02']);
  });

  it('duplicate roster entries do not duplicate a scoped student', () => {
    const dupes = [{ id: 'S01' }, { id: 'S01' }, { id: 'S02' }];
    expect(visibleStudentIds(student, dupes, null)).toEqual(['S01']);
    expect(visibleStudentIds(parent, dupes, null)).toEqual(['S02']);
  });
});

describe('canViewStudent matrix', () => {
  // Rows: [label, profile, assignedIds, { S01, S02, S03, S99 }]
  const cases = [
    ['student, no assignment', student, null, { S01: true, S02: false, S03: false, S99: false }],
    [
      'student, assignment naming all',
      student,
      ALL,
      { S01: true, S02: false, S03: false, S99: false }
    ],
    ['parent, no assignment', parent, null, { S01: false, S02: true, S03: false, S99: false }],
    [
      'parent, assignment naming all',
      parent,
      ALL,
      { S01: false, S02: true, S03: false, S99: false }
    ],
    [
      'teacher, no assignment (whole class)',
      teacher,
      null,
      { S01: true, S02: true, S03: true, S99: false }
    ],
    [
      'teacher, assigned S01+S03',
      teacher,
      ['S01', 'S03'],
      { S01: true, S02: false, S03: true, S99: false }
    ],
    ['teacher, assigned nobody', teacher, [], { S01: false, S02: false, S03: false, S99: false }],
    [
      'teacher, assigned only S02',
      teacher,
      ['S02'],
      { S01: false, S02: true, S03: false, S99: false }
    ],
    ['no profile', null, null, { S01: false, S02: false, S03: false, S99: false }],
    [
      'no profile, assignment naming all',
      null,
      ALL,
      { S01: false, S02: false, S03: false, S99: false }
    ],
    [
      'unknown role',
      { role: 'admin', student_id: 'S01' },
      null,
      { S01: false, S02: false, S03: false, S99: false }
    ],
    [
      'missing role',
      { student_id: 'S01' },
      ALL,
      { S01: false, S02: false, S03: false, S99: false }
    ],
    [
      'student with unknown own id',
      { role: 'student', student_id: 'S99' },
      null,
      { S01: false, S02: false, S03: false, S99: false }
    ],
    [
      'parent with unknown child id',
      { role: 'parent', student_id: 'S99' },
      null,
      { S01: false, S02: false, S03: false, S99: false }
    ]
  ];

  it.each(cases)('%s', (_label, profile, assigned, expected) => {
    for (const [target, want] of Object.entries(expected)) {
      expect(canViewStudent(profile, target, ROSTER, assigned), `${_label} -> ${target}`).toBe(
        want
      );
    }
  });

  it('empty-string / null / numeric targets are never viewable via the roster', () => {
    for (const target of ['', null, undefined, 1]) {
      expect(canViewStudent(student, target, ROSTER, null)).toBe(false);
      expect(canViewStudent(parent, target, ROSTER, null)).toBe(false);
      expect(canViewStudent(teacher, target, ROSTER, null)).toBe(false);
    }
  });

  it('empty roster: even a teacher with no assignment list views nobody', () => {
    expect(canViewStudent(teacher, 'S01', [], null)).toBe(false);
    expect(canViewStudent(student, 'S01', [], null)).toBe(false);
  });
});

describe('filterMistakesForRole matrix', () => {
  it.each([
    ['student sees only own mistakes', student, null, ['a1', 'a2']],
    ['student + assignment naming all still sees only own', student, ALL, ['a1', 'a2']],
    ['parent sees only linked child mistakes', parent, null, ['b1', 'b2']],
    ['parent + assignment naming all still sees only child', parent, ALL, ['b1', 'b2']],
    // Whole-class teacher: roster students only — the S99 row is not in
    // the roster, so it is excluded even with no assignment list.
    [
      'teacher, no assignment: whole roster, not non-roster rows',
      teacher,
      null,
      ['a1', 'a2', 'b1', 'b2', 'c1', 'c2']
    ],
    ['teacher assigned S01+S03', teacher, ['S01', 'S03'], ['a1', 'a2', 'c1', 'c2']],
    ['teacher assigned nobody sees nothing', teacher, [], []],
    ['no profile sees nothing', null, null, []],
    ['no profile + assignment sees nothing', null, ALL, []],
    ['unknown role sees nothing', { role: 'admin', student_id: 'S01' }, ALL, []],
    ['student with unknown id sees nothing', { role: 'student', student_id: 'S99' }, null, []],
    ['parent with unknown child sees nothing', { role: 'parent', student_id: 'S99' }, null, []]
  ])('%s', (_label, profile, assigned, expected) => {
    expect(idsOf(filterMistakesForRole(LOG, profile, ROSTER, assigned))).toEqual(expected);
  });

  it('empty log filters to empty for every role', () => {
    for (const profile of [student, parent, teacher, null]) {
      expect(filterMistakesForRole([], profile, ROSTER, null)).toEqual([]);
    }
  });

  it('non-array log filters to empty instead of throwing', () => {
    for (const log of [null, undefined, 'mistakes', 42, {}]) {
      expect(filterMistakesForRole(log, teacher, ROSTER, null)).toEqual([]);
    }
  });

  it('empty roster: scoped roles and whole-class teacher see nothing', () => {
    expect(filterMistakesForRole(LOG, student, [], null)).toEqual([]);
    expect(filterMistakesForRole(LOG, parent, [], null)).toEqual([]);
    expect(filterMistakesForRole(LOG, teacher, [], null)).toEqual([]);
  });

  it('does not mutate the input log and returns a new array', () => {
    const before = LOG.map((m) => m.id);
    const out = filterMistakesForRole(LOG, teacher, ROSTER, null);
    expect(out).not.toBe(LOG);
    expect(LOG.map((m) => m.id)).toEqual(before);
  });

  it('rows without a matching studentId are excluded', () => {
    const rows = [{ id: 'n1' }, { id: 'n2', studentId: '' }, { id: 'a1', studentId: 'S01' }];
    expect(idsOf(filterMistakesForRole(rows, teacher, ROSTER, null))).toEqual(['a1']);
    expect(idsOf(filterMistakesForRole(rows, student, ROSTER, null))).toEqual(['a1']);
  });
});

describe('isParentRole matrix', () => {
  it.each([
    ['parent', true],
    ['student', false],
    ['teacher', false],
    ['Parent', false],
    ['PARENT', false],
    ['', false],
    [null, false],
    [undefined, false],
    [0, false],
    [{ role: 'parent' }, false]
  ])('isParentRole(%s) === %s', (role, expected) => {
    expect(isParentRole(role)).toBe(expected);
  });
});

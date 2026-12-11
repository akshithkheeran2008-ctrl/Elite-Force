import { describe, expect, it } from 'vitest';
import { MISTAKES, STUDENTS } from '../src/data/index.js';
import {
  canViewStudent,
  filterMistakesForRole,
  isParentRole,
  scopedStudentId,
  visibleStudentIds
} from '../src/services/access.js';

const student = { role: 'student', student_id: 'S01' };
const parent = { role: 'parent', student_id: 'S02' };
const teacher = { role: 'teacher', student_id: null };
const unknownStudent = { role: 'student', student_id: 'S99' };

describe('scopedStudentId', () => {
  it('a student is scoped to their own id', () => {
    expect(scopedStudentId(student)).toBe('S01');
  });

  it('a parent is scoped to their linked child id', () => {
    expect(scopedStudentId(parent)).toBe('S02');
  });

  it('a teacher is not scoped to one student', () => {
    expect(scopedStudentId(teacher)).toBe(null);
  });

  it('no profile (or no linked id) scopes to nothing', () => {
    expect(scopedStudentId(null)).toBe(null);
    expect(scopedStudentId(undefined)).toBe(null);
    expect(scopedStudentId({ role: 'student', student_id: null })).toBe(null);
  });
});

describe('visibleStudentIds', () => {
  it('a student sees only their own id', () => {
    expect(visibleStudentIds(student, STUDENTS, null)).toEqual(['S01']);
  });

  it('a student whose id is not in the class sees nobody', () => {
    expect(visibleStudentIds(unknownStudent, STUDENTS, null)).toEqual([]);
  });

  it('a parent sees only their linked child', () => {
    expect(visibleStudentIds(parent, STUDENTS, null)).toEqual(['S02']);
  });

  it('a parent whose child is not in the class sees nobody', () => {
    expect(
      visibleStudentIds({ role: 'parent', student_id: 'S99' }, STUDENTS, null)
    ).toEqual([]);
  });

  it('a teacher with an assignment list sees exactly the assigned ids', () => {
    expect(visibleStudentIds(teacher, STUDENTS, ['S01', 'S03'])).toEqual(['S01', 'S03']);
  });

  it('a teacher with an empty assignment list sees nobody', () => {
    expect(visibleStudentIds(teacher, STUDENTS, [])).toEqual([]);
  });

  it('a teacher with no assignment list sees the whole demo class', () => {
    expect(visibleStudentIds(teacher, STUDENTS, null)).toEqual(
      STUDENTS.map((s) => s.id)
    );
    expect(visibleStudentIds(teacher, STUDENTS, undefined)).toHaveLength(8);
  });

  it('no profile sees nobody', () => {
    expect(visibleStudentIds(null, STUDENTS, null)).toEqual([]);
  });
});

describe('canViewStudent', () => {
  it('a student cannot see another student', () => {
    expect(canViewStudent(student, 'S01', STUDENTS, null)).toBe(true);
    expect(canViewStudent(student, 'S02', STUDENTS, null)).toBe(false);
  });

  it('a parent cannot see another child', () => {
    expect(canViewStudent(parent, 'S02', STUDENTS, null)).toBe(true);
    expect(canViewStudent(parent, 'S01', STUDENTS, null)).toBe(false);
    expect(canViewStudent(parent, 'S03', STUDENTS, null)).toBe(false);
  });

  it('a teacher sees assigned students only', () => {
    expect(canViewStudent(teacher, 'S01', STUDENTS, ['S01', 'S03'])).toBe(true);
    expect(canViewStudent(teacher, 'S03', STUDENTS, ['S01', 'S03'])).toBe(true);
    expect(canViewStudent(teacher, 'S02', STUDENTS, ['S01', 'S03'])).toBe(false);
  });

  it('a teacher with no assignment list sees everyone', () => {
    expect(canViewStudent(teacher, 'S08', STUDENTS, null)).toBe(true);
  });
});

describe('filterMistakesForRole', () => {
  it('a student sees only their own mistakes', () => {
    const mine = filterMistakesForRole(MISTAKES, student, STUDENTS, null);
    expect(mine).toHaveLength(30);
    expect(mine.every((m) => m.studentId === 'S01')).toBe(true);
  });

  it('a parent sees only their linked child’s mistakes', () => {
    const childs = filterMistakesForRole(MISTAKES, parent, STUDENTS, null);
    expect(childs.length).toBeGreaterThan(0);
    expect(childs.every((m) => m.studentId === 'S02')).toBe(true);
  });

  it('a teacher with an assignment list sees only those students’ mistakes', () => {
    const assigned = filterMistakesForRole(MISTAKES, teacher, STUDENTS, ['S01', 'S02']);
    expect(assigned.length).toBeGreaterThan(0);
    expect(assigned.every((m) => ['S01', 'S02'].includes(m.studentId))).toBe(true);
    expect(assigned.some((m) => m.studentId === 'S03')).toBe(false);
  });

  it('a teacher with no assignment list sees the whole class log', () => {
    expect(filterMistakesForRole(MISTAKES, teacher, STUDENTS, null)).toHaveLength(165);
  });

  it('no profile sees nothing', () => {
    expect(filterMistakesForRole(MISTAKES, null, STUDENTS, null)).toEqual([]);
  });
});

describe('isParentRole', () => {
  it('matches exactly the parent role', () => {
    expect(isParentRole('parent')).toBe(true);
    expect(isParentRole('student')).toBe(false);
    expect(isParentRole('teacher')).toBe(false);
    expect(isParentRole(null)).toBe(false);
  });
});

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import {
  FEEDBACK_STORAGE_KEY,
  feedbackForStudent,
  loadDemoFeedback,
  mapFeedbackRow,
  saveDemoFeedback,
  seededFeedback,
  validateFeedbackBody,
  validateFeedbackInput
} from '../src/services/feedback.js';
import { STUDENTS } from '../src/data/index.js';

beforeEach(() => {
  localStorage.removeItem(FEEDBACK_STORAGE_KEY);
});

afterEach(() => {
  localStorage.removeItem(FEEDBACK_STORAGE_KEY);
});

describe('validateFeedbackBody', () => {
  it('trims the body and returns it unchanged otherwise', () => {
    expect(validateFeedbackBody('  Good work on fractions.  ')).toBe('Good work on fractions.');
  });

  it('rejects an empty body', () => {
    expect(() => validateFeedbackBody('')).toThrow(/Write some feedback first/);
  });

  it('rejects a whitespace-only body', () => {
    expect(() => validateFeedbackBody('   \n\t  ')).toThrow(/Write some feedback first/);
  });

  it('rejects a non-string body', () => {
    expect(() => validateFeedbackBody(null)).toThrow(/Write some feedback first/);
  });

  it('accepts exactly 500 characters', () => {
    const body = 'x'.repeat(500);
    expect(validateFeedbackBody(body)).toBe(body);
  });

  it('rejects 501 characters instead of truncating', () => {
    expect(() => validateFeedbackBody('x'.repeat(501))).toThrow(
      /Feedback must be at most 500 characters/
    );
  });
});

describe('validateFeedbackInput', () => {
  it('returns the cleaned student id and body', () => {
    expect(validateFeedbackInput({ studentId: 'S01', body: '  Well done.  ' }, STUDENTS)).toEqual({
      studentId: 'S01',
      body: 'Well done.'
    });
  });

  it('rejects an unknown student', () => {
    expect(() => validateFeedbackInput({ studentId: 'S99', body: 'Hi.' }, STUDENTS)).toThrow(
      /Unknown student: S99/
    );
  });

  it('rejects an empty body for a known student', () => {
    expect(() => validateFeedbackInput({ studentId: 'S01', body: '   ' }, STUDENTS)).toThrow(
      /Write some feedback first/
    );
  });
});

describe('demo feedback store', () => {
  it('seeds two clearly-demo entries, newest first', () => {
    const list = loadDemoFeedback();
    expect(list).toHaveLength(2);
    expect(list[0].id).toBe('FB-SEED-2');
    expect(list[0].studentId).toBe('S02');
    expect(list[0].teacherName).toBe('Demo Teacher');
    expect(list[0].body).toContain('Sign errors under time pressure');
    expect(list[0].createdAt).toBe('2026-11-30T11:00:00.000Z');
    expect(list[1].id).toBe('FB-SEED-1');
    expect(list[1].studentId).toBe('S01');
    expect(list[1].body).toContain('Algebra basics need a rebuild');
    expect(list[1].createdAt).toBe('2026-11-30T10:00:00.000Z');
  });

  it('seededFeedback returns a fresh copy each time', () => {
    const a = seededFeedback();
    const b = seededFeedback();
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a[0]).not.toBe(b[0]);
  });

  it('round-trips a saved entry: newest first, seeds kept, survives a reload', () => {
    const entry = {
      id: 'FB-TEST-1',
      studentId: 'S01',
      teacherId: 'demo-teacher',
      teacherName: 'Demo Teacher',
      body: 'Practise one-variable equations daily.',
      createdAt: '2026-12-01T09:00:00.000Z'
    };
    expect(saveDemoFeedback(entry)).toBe(entry);
    const reloaded = loadDemoFeedback();
    expect(reloaded).toHaveLength(3);
    expect(reloaded[0]).toEqual(entry);
    expect(reloaded.map((f) => f.id)).toEqual(['FB-TEST-1', 'FB-SEED-2', 'FB-SEED-1']);
  });

  it('re-saving the same id replaces instead of duplicating', () => {
    const entry = {
      id: 'FB-TEST-2',
      studentId: 'S03',
      teacherId: 'demo-teacher',
      teacherName: 'Demo Teacher',
      body: 'First version.',
      createdAt: '2026-12-01T09:00:00.000Z'
    };
    saveDemoFeedback(entry);
    saveDemoFeedback({ ...entry, body: 'Edited version.' });
    const reloaded = loadDemoFeedback();
    expect(reloaded).toHaveLength(3);
    expect(reloaded[0].body).toBe('Edited version.');
  });

  it('falls back to the seed when the stored value is corrupt', () => {
    localStorage.setItem(FEEDBACK_STORAGE_KEY, 'not json at all');
    expect(loadDemoFeedback()).toHaveLength(2);
    localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify({ not: 'a list' }));
    expect(loadDemoFeedback()).toHaveLength(2);
  });
});

describe('feedbackForStudent', () => {
  it('returns only that student’s rows, newest first', () => {
    const list = [
      {
        id: 'FB-OLD',
        studentId: 'S01',
        teacherId: 't1',
        teacherName: 'Teacher',
        body: 'Old.',
        createdAt: '2026-11-01T09:00:00.000Z'
      },
      {
        id: 'FB-S02',
        studentId: 'S02',
        teacherId: 't1',
        teacherName: 'Teacher',
        body: 'For Diya.',
        createdAt: '2026-11-02T09:00:00.000Z'
      },
      {
        id: 'FB-NEW',
        studentId: 'S01',
        teacherId: 't1',
        teacherName: 'Teacher',
        body: 'New.',
        createdAt: '2026-12-01T09:00:00.000Z'
      }
    ];
    expect(feedbackForStudent(list, 'S01').map((f) => f.id)).toEqual(['FB-NEW', 'FB-OLD']);
    expect(feedbackForStudent(list, 'S02').map((f) => f.id)).toEqual(['FB-S02']);
    expect(feedbackForStudent(list, 'S09')).toEqual([]);
  });

  it('returns [] for a non-list input', () => {
    expect(feedbackForStudent(null, 'S01')).toEqual([]);
  });
});

describe('mapFeedbackRow', () => {
  it('maps a Supabase feedback row to the app shape', () => {
    expect(
      mapFeedbackRow({
        id: 'uuid-feedback',
        student_id: 'uuid-student',
        teacher_id: 'uuid-teacher',
        teacher_name: 'Ms Rao',
        body: 'Revise Algebra.',
        created_at: '2026-12-01T10:00:00.000Z'
      })
    ).toEqual({
      id: 'uuid-feedback',
      studentId: 'uuid-student',
      teacherId: 'uuid-teacher',
      teacherName: 'Ms Rao',
      body: 'Revise Algebra.',
      createdAt: '2026-12-01T10:00:00.000Z'
    });
  });
});

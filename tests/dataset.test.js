import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MISTAKES, STUDENTS, TESTS } from '../src/data/index.js';
import { classifyMistake } from '../src/services/classify.js';

// The dataset/ files are generated from src/data + the classifier.
// These tests keep them honest: if the seed data changes without a
// re-export, the counts below stop matching.
const datasetDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dataset');
const json = JSON.parse(readFileSync(join(datasetDir, 'elite-force-dataset.json'), 'utf8'));
const csvLines = readFileSync(join(datasetDir, 'elite-force-dataset.csv'), 'utf8')
  .trim()
  .split('\n');

describe('dataset files match the app data', () => {
  it('has the same 165 mistakes and 360 marks lost as the app', () => {
    expect(json.mistakes).toHaveLength(165);
    expect(MISTAKES).toHaveLength(165);
    const marks = json.mistakes.reduce((sum, m) => sum + m.marksLost, 0);
    expect(marks).toBe(360);
    expect(json.meta.counts.totalMarksLost).toBe(360);
  });

  it('lists the same students, subjects and tests', () => {
    expect(json.students).toEqual(STUDENTS);
    expect(json.tests).toEqual(TESTS);
    expect(json.students).toHaveLength(8);
    expect(json.subjects).toHaveLength(6);
  });

  it('carries the engine classification for every mistake', () => {
    for (const [i, m] of json.mistakes.entries()) {
      expect(m.id).toBe(MISTAKES[i].id);
      expect(m.errorType).toBe(classifyMistake(MISTAKES[i]).type);
    }
  });

  it('reproduces the known worked examples', () => {
    const aarav = json.mistakes.filter((m) => m.studentId === 'S01');
    expect(aarav).toHaveLength(30);
    expect(aarav.reduce((sum, m) => sum + m.marksLost, 0)).toBe(73);
    const algebra = json.mistakes.filter((m) => m.topic === 'Algebra');
    expect(algebra.reduce((sum, m) => sum + m.marksLost, 0)).toBe(57);
  });

  it('CSV has a header plus one row per mistake', () => {
    expect(csvLines).toHaveLength(166);
    expect(csvLines[0]).toContain('id,studentId,studentName');
    expect(csvLines[0]).toContain('errorType');
    expect(csvLines[1]).toMatch(/^M-001,S01,Aarav Sharma,/);
  });
});

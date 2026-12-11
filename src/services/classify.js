/**
 * @file Rule-based mistake classifier.
 *
 * Priority order is deliberate and explainable — the first matching rule
 * wins, and every verdict carries its reasons in plain language:
 *   1. misreading     — the student answered a different question.
 *   2. conceptual     — the student did not know the concept yet.
 *   3. time-pressure  — the student rushed (flagged, or finished in under
 *                       35% of the allocated time).
 *   4. careless       — the student knew the concept and was not rushed,
 *                       but still slipped (or nothing else was recorded).
 *
 * @typedef {Object} MistakeInput
 * @property {boolean} misread
 * @property {boolean} knewConcept
 * @property {boolean} rushed
 * @property {boolean} slip
 * @property {number} timeTakenSec
 * @property {number} timeAllocatedSec
 * @property {string} detail
 */

/**
 * Classify one mistake. Pure function — same input, same verdict.
 * @param {MistakeInput} m
 * @returns {{ type: string, reasons: string[], confidence: 'high' | 'medium' }}
 */
export function classifyMistake(m) {
  if (m.misread) {
    return {
      type: 'misreading',
      reasons: [
        'The question was misread — the answer does not match what was asked.',
        m.detail ? `Logged note: ${m.detail}` : 'No further note was logged.'
      ],
      confidence: 'high'
    };
  }
  if (!m.knewConcept) {
    return {
      type: 'conceptual',
      reasons: [
        'The student did not know the concept yet — the working starts from a wrong idea.',
        m.detail ? `Logged note: ${m.detail}` : 'No further note was logged.'
      ],
      confidence: 'high'
    };
  }
  // Integer comparison: 0.35 * 180 is 62.999… in floating point, so a 63s
  // finish would wrongly miss the 35% threshold. time*100 <= 35*allocated
  // is exact.
  const rushedByClock = m.timeAllocatedSec > 0 && m.timeTakenSec * 100 <= 35 * m.timeAllocatedSec;
  if (m.rushed || rushedByClock) {
    return {
      type: 'time-pressure',
      reasons: [
        m.rushed
          ? 'The mistake was flagged as rushed by the teacher.'
          : 'Finished in under 35% of the allocated time, so the working was rushed.',
        `Time taken ${m.timeTakenSec}s of ${m.timeAllocatedSec}s allocated.`,
        m.slip ? 'The slip itself (a dropped sign or digit) fits a rushed attempt.' : ''
      ].filter(Boolean),
      confidence: 'high'
    };
  }
  if (m.slip) {
    return {
      type: 'careless',
      reasons: [
        'The concept was known and there was no rush — this was a slip in execution.',
        m.detail ? `Logged note: ${m.detail}` : 'No further note was logged.'
      ],
      confidence: 'high'
    };
  }
  return {
    type: 'careless',
    reasons: [
      'No concept gap, rush or misread was recorded, so this is most likely a slip.',
      'Confidence is medium: ask the student to re-do the question to confirm.'
    ],
    confidence: 'medium'
  };
}

/**
 * Classify a whole log, returning new objects with `type` filled in.
 * The input array is never mutated.
 * @template {MistakeInput} T
 * @param {T[]} mistakes
 * @returns {(T & { type: string })[]}
 */
export function classifyAll(mistakes) {
  return mistakes.map((m) => ({ ...m, type: classifyMistake(m).type }));
}

/**
 * @file Fix plan: turn a profile into a prioritised, week-by-week plan.
 * The plan attacks the topics that cost the most marks first. Recovery is
 * estimated at 70% of the marks lost on a topic — a fix never recovers
 * everything, and the plan says so instead of promising 100%.
 */

export const FIX_RATE = 0.7;

/**
 * @typedef {Object} FixStep
 * @property {number} rank
 * @property {string} focus topic (with subject)
 * @property {string} errorType
 * @property {number} mistakes
 * @property {number} marksLost
 * @property {number} estimatedRecovery marks expected back at FIX_RATE
 * @property {string} action what to do
 * @property {string} drill the concrete practice
 * @property {number} sessionsPerWeek
 * @property {number} weeks
 */

/** @type {Record<string, { action: string, drill: string }>} */
const TYPE_GUIDANCE = {
  conceptual: {
    action: 'Re-teach the concept from the basics, then rebuild with worked examples.',
    drill: '5 guided examples, then 10 unaided questions on the same concept — no timer.'
  },
  careless: {
    action: 'Add a checking habit: re-read the question and the final line before moving on.',
    drill: 'A 3-point checklist (sign, unit, copy) on every question for one week.'
  },
  'time-pressure': {
    action: 'Practise under a timer in short bursts, so speed stops costing accuracy.',
    drill: 'Timed sets of 5 questions in 12 minutes, then review every slip, not just the score.'
  },
  misreading: {
    action: 'Train question reading: underline the asked quantity before starting.',
    drill: '10 questions where the only task is to write down what is being asked.'
  }
};

/**
 * @param {import('./profile.js').ErrorProfile} profile
 * @param {import('./profile.js').ClassifiedMistake[]} [mistakes]
 * @returns {{ steps: FixStep[], totalRecoverable: number, totalMarksLost: number }}
 */
export function fixPlan(profile, mistakes = []) {
  const steps = profile.byTopic.slice(0, 4).map((topicRow, i) => {
    // Dominant error type for THIS topic (exact, from the log); fall back
    // to the student's overall top type when no log was supplied.
    let errorType = profile.topType;
    if (mistakes.length > 0) {
      /** @type {Record<string, number>} */
      const byTypeMarks = {};
      for (const m of mistakes) {
        if (
          m.studentId === profile.studentId &&
          m.subject === topicRow.subject &&
          m.topic === topicRow.topic
        ) {
          byTypeMarks[m.type] = (byTypeMarks[m.type] ?? 0) + m.marksLost;
        }
      }
      for (const [t, marks] of Object.entries(byTypeMarks)) {
        const current = byTypeMarks[errorType] ?? 0;
        if (marks > current) errorType = t;
      }
    }
    const guidance = TYPE_GUIDANCE[errorType] ?? {
      action: 'Add a checking habit: re-read the question and the final line before moving on.',
      drill: 'A 3-point checklist (sign, unit, copy) on every question for one week.'
    };
    return {
      rank: i + 1,
      focus: `${topicRow.topic} (${topicRow.subject})`,
      errorType,
      mistakes: topicRow.count,
      marksLost: topicRow.marksLost,
      estimatedRecovery: Math.round(topicRow.marksLost * FIX_RATE * 10) / 10,
      action: guidance.action,
      drill: guidance.drill,
      sessionsPerWeek: topicRow.marksLost >= 9 ? 3 : 2,
      weeks: 2
    };
  });
  return {
    steps,
    totalRecoverable: Math.round(steps.reduce((s, st) => s + st.estimatedRecovery, 0) * 10) / 10,
    totalMarksLost: profile.totalMarksLost
  };
}

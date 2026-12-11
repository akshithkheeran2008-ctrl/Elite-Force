/**
 * @file src/components/ai/aiHelpers.js
 * Pure helpers shared by the AI-feature surfaces. Everything here is
 * computed from real context data only — nothing is invented.
 *
 * - buildTutorHistorySummary: the factual history summary sent to the
 *   tutor prompt. Empty history yields the explicit "no recorded
 *   history" marker (NO_HISTORY_TEXT) and never a fabricated past.
 * - buildMistakeProfileSummary: a compact factual profile summary for
 *   the mistake analyzer.
 * - validateStudyPlanInputs: study-planner input validation (future
 *   exam date, hours 0.5-12, at least one subject).
 * - parseStudyPlanDays: tolerant parsing of a model's day-by-day plan
 *   into { title, lines } sections; unformatted text becomes one
 *   "Plan" section instead of being dropped.
 */

import { ERROR_TYPE_LABELS } from '../../data/index.js';
import { NO_HISTORY_TEXT } from '../../services/aiPrompts.js';

/**
 * @param {import('../../services/profile.js').ClassifiedMistake[]} mistakes
 * @param {string} studentId
 * @returns {import('../../services/profile.js').ClassifiedMistake[]}
 */
function mistakesOf(mistakes, studentId) {
  return mistakes.filter((m) => m.studentId === studentId);
}

/**
 * Build the tutor's history summary from real data only.
 * @param {{ mistakes: import('../../services/profile.js').ClassifiedMistake[], profile: import('../../services/profile.js').ErrorProfile, studentName: string }} args
 * @returns {string}
 */
export function buildTutorHistorySummary({ mistakes, profile, studentName }) {
  const mine = mistakesOf(mistakes, profile.studentId);
  if (mine.length === 0) return NO_HISTORY_TEXT;
  const lines = [
    `Student: ${studentName} (${profile.studentId})`,
    `Mistakes recorded: ${profile.totalMistakes}`,
    `Marks lost: ${profile.totalMarksLost}`,
    `Top error type: ${ERROR_TYPE_LABELS[profile.topType] ?? profile.topType} — ${profile.byType[profile.topType]?.count ?? 0} mistakes, ${profile.topTypeMarksLost} marks lost`
  ];
  const topTopics = profile.byTopic.slice(0, 3);
  if (topTopics.length > 0) {
    lines.push(
      'Top topics: ' +
        topTopics.map((t) => `${t.topic} (${t.subject}): ${t.count} mistakes, ${t.marksLost} marks`).join('; ')
    );
  }
  // Most recent first: the log is oldest-first, so reverse it.
  const recent = [...mine].reverse().slice(0, 3);
  lines.push('Most recent mistakes:');
  for (const m of recent) {
    lines.push(`- ${m.testId}, ${m.subject} / ${m.topic}, ${m.marksLost} marks lost: ${m.detail}`);
  }
  return lines.join('\n');
}

/**
 * Compact factual profile summary for the mistake analyzer.
 * @param {import('../../services/profile.js').ErrorProfile} profile
 * @returns {string}
 */
export function buildMistakeProfileSummary(profile) {
  if (profile.totalMistakes === 0) return NO_HISTORY_TEXT;
  const topTopic = profile.byTopic[0];
  return [
    `Mistakes recorded: ${profile.totalMistakes}`,
    `Marks lost: ${profile.totalMarksLost}`,
    `Top error type: ${ERROR_TYPE_LABELS[profile.topType] ?? profile.topType} (${profile.topTypeMarksLost} marks lost)`,
    topTopic
      ? `Top topic: ${topTopic.topic} (${topTopic.subject}) — ${topTopic.count} mistakes, ${topTopic.marksLost} marks lost`
      : 'Top topic: none recorded'
  ].join('\n');
}

/** Today's date as a local YYYY-MM-DD string. */
export function todayLocalDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Validate study-planner inputs. The exam date must be a future date
 * (today does not count), hours/day must be 0.5-12, and at least one
 * subject must be selected.
 * @param {{ examDate: string, hoursPerDay: number, subjects: string[] }} args
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateStudyPlanInputs({ examDate, hoursPerDay, subjects }) {
  const errors = [];
  if (typeof examDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) {
    errors.push('Pick an exam date.');
  } else if (examDate <= todayLocalDateString()) {
    errors.push('The exam date must be in the future.');
  }
  if (typeof hoursPerDay !== 'number' || !Number.isFinite(hoursPerDay)) {
    errors.push('Hours per day must be a number.');
  } else if (hoursPerDay < 0.5 || hoursPerDay > 12) {
    errors.push('Hours per day must be between 0.5 and 12.');
  }
  if (!Array.isArray(subjects) || subjects.length === 0) {
    errors.push('Pick at least one subject.');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Parse a model's day-by-day plan into sections. A line starting with
 * "## " begins a new section; anything before the first heading goes
 * into a leading "Plan" section. Lines are kept verbatim (minus the
 * leading "- " bullet, when present) so imperfect formatting still
 * renders as a list instead of being lost.
 * @param {string} text
 * @returns {{ title: string, lines: string[] }[]}
 */
export function parseStudyPlanDays(text) {
  const sections = [];
  let current = /** @type {{ title: string, lines: string[] }} */ ({ title: 'Plan', lines: [] });
  for (const rawLine of String(text ?? '').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      if (current.lines.length > 0 || sections.length > 0) sections.push(current);
      current = { title: line.slice(3).trim() || 'Day', lines: [] };
    } else {
      current.lines.push(line.replace(/^-+\s*/, ''));
    }
  }
  if (current.lines.length > 0 || sections.length === 0) sections.push(current);
  return sections;
}

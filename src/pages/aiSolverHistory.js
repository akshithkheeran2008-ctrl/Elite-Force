/**
 * @file src/pages/aiSolverHistory.js
 * Prompt-history trimming for the AI Solver thread (page layer).
 *
 * The solver sends earlier Q&A plus the new question as the builder's
 * single `question` field. That field is capped by the prompt builder
 * at PROMPT_LIMITS.question (2000 chars, tail-truncated), and the
 * whole prompt at MAX_PROMPT_CHARS (3900) with grounding truncated
 * first — so an ever-growing thread would eventually push the NEW
 * question (which sits at the end) into the truncated tail.
 *
 * To keep many-questions-in-one-thread safe, the page trims history
 * BEFORE calling the builder: whole exchanges are dropped oldest
 * first until history + scaffolding + the full new question fit the
 * question-field cap. The new question is never truncated here, and
 * the thread shown in the UI keeps every exchange — only the copy
 * sent as prompt context is trimmed. The builder's own caps (subject
 * lock never cut, grounding truncated before the question) remain
 * the backstop.
 */
import { PROMPT_LIMITS } from '../services/aiPrompts.js';

/** @typedef {{ role: 'user' | 'ai', text: string }} ThreadEntry */

const HISTORY_PREFIX = 'Previous exchanges in this thread:\n';
const NEW_QUESTION_MARKER = '\n\nNew question:\n';

/**
 * Character budget for the history block sent with a new question:
 * whatever the builder's question-field cap leaves after the full
 * new question and the scaffolding around it. Never negative.
 * @param {string} newQuestion
 * @returns {number}
 */
export function solverHistoryBudget(newQuestion) {
  return Math.max(
    0,
    PROMPT_LIMITS.question -
      HISTORY_PREFIX.length -
      NEW_QUESTION_MARKER.length -
      String(newQuestion ?? '').length
  );
}

/** @param {ThreadEntry} entry */
function formatEntry(entry) {
  return `${entry.role === 'user' ? 'Q' : 'A'}: ${entry.text}`;
}

/**
 * Group a flat thread into exchanges. An exchange starts at a user
 * entry and includes the AI entry that follows it; a leading AI
 * entry (should not happen) forms its own exchange so nothing is
 * silently merged into a later question.
 * @param {ThreadEntry[]} history
 * @returns {ThreadEntry[][]}
 */
function groupExchanges(history) {
  /** @type {ThreadEntry[][]} */
  const exchanges = [];
  for (const entry of history) {
    if (entry.role === 'user' || exchanges.length === 0) {
      exchanges.push([entry]);
    } else {
      exchanges[exchanges.length - 1].push(entry);
    }
  }
  return exchanges;
}

/**
 * Drop oldest whole exchanges until the formatted history fits the
 * budget left by `newQuestion`. The newest exchanges are kept as a
 * contiguous suffix; entries are never cut mid-text. If even the
 * newest exchange does not fit, no history is sent — the new
 * question still goes in full.
 * @param {ThreadEntry[]} history
 * @param {string} newQuestion
 * @returns {ThreadEntry[]} the history entries to send as context
 */
export function trimThreadHistory(history, newQuestion) {
  const budget = solverHistoryBudget(newQuestion);
  if (!history.length || budget === 0) return [];
  const exchanges = groupExchanges(history);
  /** @type {ThreadEntry[][]} */
  const kept = [];
  let used = 0;
  for (let i = exchanges.length - 1; i >= 0; i -= 1) {
    const block = exchanges[i].map(formatEntry).join('\n');
    // +1 for the newline joining this block to the ones after it.
    const cost = block.length + (kept.length > 0 ? 1 : 0);
    if (used + cost > budget) break;
    kept.unshift(exchanges[i]);
    used += cost;
  }
  return kept.flat();
}

/**
 * Build the builder's `question` field: trimmed earlier exchanges
 * (when any fit) followed by the new question in full. With no
 * history that fits, the new question is sent on its own.
 * @param {ThreadEntry[]} history
 * @param {string} newQuestion
 * @returns {string}
 */
export function buildSolverContext(history, newQuestion) {
  const kept = trimThreadHistory(history, newQuestion);
  if (kept.length === 0) return newQuestion;
  return HISTORY_PREFIX + kept.map(formatEntry).join('\n') + NEW_QUESTION_MARKER + newQuestion;
}

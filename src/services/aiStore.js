/**
 * @file src/services/aiStore.js
 * Persistence for AI interactions (Supabase table `ai_interactions`,
 * see supabase/migrations/002_ai_interactions.sql).
 *
 * Privacy rule: only a TRUNCATED summary of the input is stored —
 * the first 500 characters — and the model's output text. Full
 * prompts are never stored, so free text with potential personal
 * details is not kept beyond what the log needs.
 */

import { AI_TASKS } from './aiPrompts.js';

/** Longest input summary stored (characters). */
export const AI_INTERACTION_SUMMARY_CHARS = 500;

/** Longest output text stored (characters). */
export const AI_INTERACTION_OUTPUT_CHARS = 8000;

/**
 * Strip control characters, keeping tab (0x09) and newline (0x0A).
 * Written as a char-code scan (not a regex) so the intent is explicit.
 * @param {string} value
 * @returns {string}
 */
function stripControlChars(value) {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    const isControl =
      (code >= 0x00 && code <= 0x08) ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f;
    if (!isControl) out += ch;
  }
  return out;
}

/**
 * Truncate free-text input to the stored summary: control characters
 * stripped, trimmed, first 500 characters only.
 * @param {unknown} input
 * @returns {string}
 */
export function summarizeInput(input) {
  if (typeof input !== 'string') return '';
  return stripControlChars(input).trim().slice(0, AI_INTERACTION_SUMMARY_CHARS);
}

/**
 * @typedef {{ userId: string, task: string, input: string, outputText?: string, model?: string }} SaveAiInteractionInput
 * @typedef {{ user_id: string, task: string, input_summary: string, output_text: string, model: string }} AiInteractionRow
 */

/**
 * Build the database row for an interaction, or null when the record
 * is invalid (missing user, unknown task). Never stores the full input.
 * @param {SaveAiInteractionInput} record
 * @returns {AiInteractionRow | null}
 */
export function buildAiInteractionRow(record) {
  if (!record || typeof record.userId !== 'string' || !record.userId.trim()) return null;
  if (typeof record.task !== 'string' || !AI_TASKS.includes(/** @type {import('./aiPrompts.js').AiTask} */ (record.task))) return null;
  return {
    user_id: record.userId.trim(),
    task: record.task,
    input_summary: summarizeInput(record.input),
    output_text:
      typeof record.outputText === 'string'
        ? record.outputText.slice(0, AI_INTERACTION_OUTPUT_CHARS)
        : '',
    model: typeof record.model === 'string' ? record.model.slice(0, 100) : ''
  };
}

/**
 * Save one AI interaction for the signed-in user. The row is
 * owner-only under RLS (user_id = auth.uid()); pass the Supabase
 * client from getSupabaseClient(), or null in demo mode.
 * @param {import('@supabase/supabase-js').SupabaseClient | null} client
 * @param {SaveAiInteractionInput} record
 * @returns {Promise<{ ok: boolean, id?: string, error?: string, code?: string }>}
 */
export async function saveAiInteraction(client, record) {
  if (!client) {
    return { ok: false, error: 'Supabase is not configured.', code: 'NOT_CONFIGURED' };
  }
  const row = buildAiInteractionRow(record);
  if (!row) {
    return { ok: false, error: 'Invalid AI interaction record.', code: 'INVALID_INPUT' };
  }
  const { data, error } = await client
    .from('ai_interactions')
    .insert(row)
    .select('id')
    .single();
  if (error) {
    return { ok: false, error: error.message, code: 'STORE_ERROR' };
  }
  const id = /** @type {{ id?: unknown } | null} */ (data)?.id;
  return { ok: true, id: typeof id === 'string' ? id : '' };
}

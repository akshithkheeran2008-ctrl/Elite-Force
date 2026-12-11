/**
 * @file src/services/studyPlans.js
 * Persistence for AI study plans (Supabase table `study_plans`,
 * see supabase/migrations/005_study_plans.sql).
 *
 * Demo mode (no Supabase client): plans live in module-level memory
 * for this session only — the same demo-mode rule as the rest of the
 * app. Connected mode: plans are saved/loaded owner-only via RLS
 * (user_id = auth.uid()). Saving never throws: failures return
 * `{ ok: false, ... }` so the UI can still show the plan.
 */

/**
 * @typedef {{ id: string, userId: string, studentId: string, examDate: string, hoursPerDay: number, planJson: unknown, createdAt: string }} StudyPlan
 * @typedef {{ user_id: string, student_id: string, exam_date: string, hours_per_day: number, plan_json: unknown }} StudyPlanRow
 */

/** Demo-mode in-memory plans, newest first. */
let demoPlans = /** @type {StudyPlan[]} */ ([]);

/** @param {unknown} value @returns {string} */
function asText(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * Build the database row for a plan, or null when invalid.
 * @param {{ userId: unknown, studentId: unknown, examDate: unknown, hoursPerDay: unknown, planJson: unknown }} record
 * @returns {StudyPlanRow | null}
 */
export function buildStudyPlanRow(record) {
  const userId = asText(record.userId).trim();
  if (!userId) return null;
  if (typeof record.hoursPerDay !== 'number' || !Number.isFinite(record.hoursPerDay)) return null;
  return {
    user_id: userId,
    student_id: asText(record.studentId),
    exam_date: asText(record.examDate),
    hours_per_day: record.hoursPerDay,
    plan_json: record.planJson ?? null
  };
}

/**
 * Save a study plan. Pass the Supabase client, or null in demo mode.
 * @param {import('@supabase/supabase-js').SupabaseClient | null} client
 * @param {{ userId: string, studentId: string, examDate: string, hoursPerDay: number, planJson: unknown }} record
 * @returns {Promise<{ ok: boolean, id?: string, demo?: boolean, error?: string, code?: string }>}
 */
export async function saveStudyPlan(client, record) {
  if (!client) {
    const plan = {
      id: `demo-${Date.now()}-${demoPlans.length + 1}`,
      userId: record.userId,
      studentId: record.studentId,
      examDate: record.examDate,
      hoursPerDay: record.hoursPerDay,
      planJson: record.planJson,
      createdAt: new Date().toISOString()
    };
    demoPlans = [plan, ...demoPlans];
    return { ok: true, id: plan.id, demo: true };
  }
  const row = buildStudyPlanRow(record);
  if (!row) {
    return { ok: false, error: 'Invalid study plan record.', code: 'INVALID_INPUT' };
  }
  const { data, error } = await client.from('study_plans').insert(row).select('id').single();
  if (error) {
    return { ok: false, error: error.message, code: 'STORE_ERROR' };
  }
  const id = /** @type {{ id?: unknown } | null} */ (data)?.id;
  return { ok: true, id: typeof id === 'string' ? id : '' };
}

/**
 * Load this user's saved plans, newest first. Demo mode returns the
 * in-memory plans for the session.
 * @param {import('@supabase/supabase-js').SupabaseClient | null} client
 * @param {string} userId
 * @returns {Promise<{ ok: boolean, plans: StudyPlan[], demo?: boolean, error?: string, code?: string }>}
 */
export async function loadStudyPlans(client, userId) {
  if (!client) {
    return { ok: true, plans: demoPlans.filter((p) => p.userId === userId), demo: true };
  }
  const { data, error } = await client
    .from('study_plans')
    .select('id, user_id, student_id, exam_date, hours_per_day, plan_json, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) {
    return { ok: false, plans: [], error: error.message, code: 'STORE_ERROR' };
  }
  const plans = (Array.isArray(data) ? data : []).map((row) => ({
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    studentId: String(row.student_id ?? ''),
    examDate: String(row.exam_date ?? ''),
    hoursPerDay: typeof row.hours_per_day === 'number' ? row.hours_per_day : 0,
    planJson: row.plan_json ?? null,
    createdAt: String(row.created_at ?? '')
  }));
  return { ok: true, plans };
}

/** Test/demo helper: clear the in-memory plans. */
export function clearDemoStudyPlans() {
  demoPlans = [];
}

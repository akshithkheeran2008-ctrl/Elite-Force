-- Elite Force — migration 002: AI interaction log.
--
-- Run after 001_init.sql in the Supabase Dashboard -> SQL Editor
-- (see SUPABASE_SETUP.md, section 8). Creates one table,
-- `ai_interactions`, for the AI backend (api/gemini.js +
-- src/services/aiClient.js).
--
-- Privacy: only a TRUNCATED summary of the input is stored — the
-- first 500 characters (see summarizeInput() in
-- src/services/aiStore.js). Full prompts are NEVER stored, so free
-- text with potential personal details is not kept beyond what the
-- log needs. The model's output text is stored in full (capped at
-- 8000 characters by the app) so a teacher can review what the AI
-- actually said.
--
-- Row Level Security: owner-only SELECT / INSERT / DELETE on
-- user_id = auth.uid(). There is NO update policy — a logged
-- interaction is immutable. No policy grants anything to anon, so
-- anonymous users get nothing. The service-role key bypasses RLS
-- entirely, so no policy is ever written for it.

create table if not exists public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task text not null
    check (task in ('mistake-analysis', 'question-solve', 'tutor', 'study-plan')),
  input_summary text not null default '',
  output_text text not null default '',
  model text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists ai_interactions_user_id_idx
  on public.ai_interactions (user_id);
create index if not exists ai_interactions_created_at_idx
  on public.ai_interactions (created_at);

-- ---------------------------------------------------------------------------
-- Row Level Security — enabled; owner-only; anon gets nothing.
-- ---------------------------------------------------------------------------

alter table public.ai_interactions enable row level security;

drop policy if exists "ai_interactions_select_own" on public.ai_interactions;
create policy "ai_interactions_select_own" on public.ai_interactions
  for select using (user_id = auth.uid());

drop policy if exists "ai_interactions_insert_own" on public.ai_interactions;
create policy "ai_interactions_insert_own" on public.ai_interactions
  for insert with check (user_id = auth.uid());

drop policy if exists "ai_interactions_delete_own" on public.ai_interactions;
create policy "ai_interactions_delete_own" on public.ai_interactions
  for delete using (user_id = auth.uid());

-- Deliberately NO update policy: logged interactions are immutable.

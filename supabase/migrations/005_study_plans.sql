-- Elite Force — migration 005: AI study plans.
--
-- Run after 001_init.sql in the Supabase Dashboard -> SQL Editor
-- (see SUPABASE_SETUP.md). Creates one table, `study_plans`, for the
-- AI Study Planner (src/pages/AiStudyPlanner.jsx +
-- src/services/studyPlans.js). A plan is the model's day-by-day
-- schedule stored as JSON, together with the inputs that produced
-- it (exam date, hours per day, student).
--
-- Row Level Security: owner-only SELECT / INSERT / UPDATE / DELETE
-- on user_id = auth.uid(). No policy grants anything to anon, so
-- anonymous users get nothing. The service-role key bypasses RLS
-- entirely, so no policy is ever written for it.

create table if not exists public.study_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  student_id text not null default '',
  exam_date date,
  hours_per_day numeric not null default 2
    check (hours_per_day >= 0.5 and hours_per_day <= 12),
  plan_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists study_plans_user_id_idx
  on public.study_plans (user_id);
create index if not exists study_plans_created_at_idx
  on public.study_plans (created_at);

-- ---------------------------------------------------------------------------
-- Row Level Security — enabled; owner-only; anon gets nothing.
-- ---------------------------------------------------------------------------

alter table public.study_plans enable row level security;

drop policy if exists "study_plans_owner_all" on public.study_plans;
create policy "study_plans_owner_all" on public.study_plans
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

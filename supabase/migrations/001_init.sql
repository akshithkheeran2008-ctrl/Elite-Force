-- Elite Force — Phase 1 schema (Supabase / PostgreSQL).
--
-- Run this whole file once in the Supabase Dashboard -> SQL Editor
-- (see SUPABASE_SETUP.md). It is idempotent for the objects it creates
-- where that is cheap (policies are dropped before they are recreated),
-- but it is written to be run once on a fresh project.
--
-- Design notes:
-- * The app classifies a mistake with its own engine FIRST
--   (src/services/classify.js). The database stores the verdict
--   (mistakes.type); it never classifies anything itself.
-- * `mistakes.code` is the human-readable code shown in the UI
--   ("M-166" style). `mistakes.id` is the UUID primary key and the
--   thing other tables reference.
-- * The service-role key bypasses RLS entirely, so no policy is ever
--   written for it — and that key must NEVER appear in frontend code.
--   Everything the browser does goes through the anon key + RLS.
-- * `handle_new_user()` creates the profiles row on signup. The role
--   comes from the sign-up metadata (`role` = 'teacher' | 'student',
--   default 'student'). Self-selecting 'teacher' at sign-up is a
--   Phase 1 demo convenience: a later phase should let an admin assign
--   teacher roles instead of trusting sign-up metadata.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  name text not null,
  grade text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  display_name text,
  role text not null default 'student'
    check (role in ('teacher', 'student')),
  student_id uuid references public.students (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tests (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  date date,
  total_marks integer check (total_marks > 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mistakes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  student_id uuid not null references public.students (id) on delete cascade,
  test_id uuid references public.tests (id) on delete set null,
  subject text not null,
  topic text not null,
  question text not null default '',
  marks_lost integer not null check (marks_lost between 1 and 10),
  time_taken_sec integer not null check (time_taken_sec between 5 and 180),
  time_allocated_sec integer not null default 180 check (time_allocated_sec > 0),
  rushed boolean not null default false,
  misread boolean not null default false,
  knew_concept boolean not null default true,
  slip boolean not null default false,
  detail text not null default '',
  type text not null check (type in ('conceptual', 'careless', 'time-pressure', 'misreading')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.performance_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  test_id uuid references public.tests (id) on delete set null,
  score numeric not null check (score >= 0),
  total_marks integer not null check (total_marks > 0),
  computed_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  unique (student_id, test_id)
);

-- Helpful indexes for the queries the app actually runs.
create index if not exists mistakes_student_id_idx on public.mistakes (student_id);
create index if not exists mistakes_test_id_idx on public.mistakes (test_id);
create index if not exists mistakes_created_by_idx on public.mistakes (created_by);
create index if not exists performance_records_student_id_idx
  on public.performance_records (student_id);
create index if not exists students_user_id_idx on public.students (user_id);
create index if not exists students_created_by_idx on public.students (created_by);

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists students_set_updated_at on public.students;
create trigger students_set_updated_at
  before update on public.students
  for each row execute function public.set_updated_at();

drop trigger if exists tests_set_updated_at on public.tests;
create trigger tests_set_updated_at
  before update on public.tests
  for each row execute function public.set_updated_at();

drop trigger if exists mistakes_set_updated_at on public.mistakes;
create trigger mistakes_set_updated_at
  before update on public.mistakes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security — enabled on EVERY table; anon gets nothing.
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.tests enable row level security;
alter table public.mistakes enable row level security;
alter table public.performance_records enable row level security;

-- profiles: a user reads/updates only their own row; the row is created by
-- the handle_new_user() trigger (security definer), not by the client.
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- students: teachers manage only the students they created; a student
-- reads only the student row linked to their own auth user.
drop policy if exists "students_teacher_manage_own" on public.students;
create policy "students_teacher_manage_own" on public.students
  for all using (created_by = auth.uid()) with check (created_by = auth.uid());

drop policy if exists "students_select_own" on public.students;
create policy "students_select_own" on public.students
  for select using (user_id = auth.uid());

-- tests: teachers manage only the tests they created; a student reads a
-- test only if they have a mistake logged against it.
drop policy if exists "tests_teacher_manage_own" on public.tests;
create policy "tests_teacher_manage_own" on public.tests
  for all using (created_by = auth.uid()) with check (created_by = auth.uid());

drop policy if exists "tests_student_select_linked" on public.tests;
create policy "tests_student_select_linked" on public.tests
  for select using (
    exists (
      select 1 from public.mistakes m
      where m.test_id = tests.id
        and m.student_id in (
          select s.id from public.students s where s.user_id = auth.uid()
        )
    )
  );

-- mistakes: teachers manage mistakes they created, or mistakes of students
-- they created; a student reads only their own mistakes.
drop policy if exists "mistakes_teacher_manage_own" on public.mistakes;
create policy "mistakes_teacher_manage_own" on public.mistakes
  for all using (
    created_by = auth.uid()
    or student_id in (
      select s.id from public.students s where s.created_by = auth.uid()
    )
  )
  with check (
    created_by = auth.uid()
    or student_id in (
      select s.id from public.students s where s.created_by = auth.uid()
    )
  );

drop policy if exists "mistakes_student_select_own" on public.mistakes;
create policy "mistakes_student_select_own" on public.mistakes
  for select using (
    student_id in (
      select s.id from public.students s where s.user_id = auth.uid()
    )
  );

-- performance_records: same shape as mistakes — teachers manage their own
-- students' records; a student reads only their own.
drop policy if exists "performance_records_teacher_manage_own"
  on public.performance_records;
create policy "performance_records_teacher_manage_own"
  on public.performance_records
  for all using (
    created_by = auth.uid()
    or student_id in (
      select s.id from public.students s where s.created_by = auth.uid()
    )
  )
  with check (
    created_by = auth.uid()
    or student_id in (
      select s.id from public.students s where s.created_by = auth.uid()
    )
  );

drop policy if exists "performance_records_student_select_own"
  on public.performance_records;
create policy "performance_records_student_select_own"
  on public.performance_records
  for select using (
    student_id in (
      select s.id from public.students s where s.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- handle_new_user(): create the profiles row on signup.
-- Trigger is the single place a profile is created, so the app never has
-- to write to profiles itself after sign-up.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    coalesce(nullif(new.raw_user_meta_data ->> 'role', ''), 'student')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

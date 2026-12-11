-- Elite Force — role hardening + teacher assignments (migration 004).
--
-- Run this whole file once in the Supabase Dashboard -> SQL Editor,
-- after 001_init.sql. It closes the Phase 1 hole where anyone could
-- self-assign the teacher role at sign-up, and adds the `assignments`
-- table behind "Tests & Assignments" on the teacher dashboard.
--
-- What changes, and why:
-- * `handle_new_user()` no longer trusts sign-up metadata for the role:
--   every new profile is created as 'student', no matter what `role`
--   the sign-up request carried. Teacher promotion is admin-only (see
--   the SQL at the bottom of this file).
-- * `students.email` (nullable, unique where present) lets a teacher
--   create a student row before the student signs up; the trigger then
--   links the new profile to that row (`profiles.student_id`) and marks
--   the student row as belonging to that auth user (`students.user_id`).
-- * A signed-in user can no longer change their own `profiles.role`:
--   the UPDATE policy only allows a row whose role is unchanged, and
--   the UPDATE privilege on the `role` column is revoked from the
--   `authenticated` and `anon` roles. Both layers leave the admin /
--   service-role path untouched (service_role bypasses RLS entirely;
--   the `postgres` dashboard role bypasses both RLS and grants).
-- * `assignments` holds one row per test assigned by a teacher, with
--   the due date and the assigned student ids. Teachers see only
--   their own rows.
--
-- ---------------------------------------------------------------------------
-- Teacher promotion (ADMIN ONLY — run in the SQL Editor as postgres).
--
--   update public.profiles set role = 'teacher'
--     where email = 'teacher@school.in';
--
-- Demote back to student:
--
--   update public.profiles set role = 'student'
--     where email = 'teacher@school.in';
--
-- Never expose this as an app feature: the app has no way to promote
-- anyone, and the trigger below always creates students.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- students.email — the link key between a teacher-created student row
-- and the profile created when that student signs up.
-- ---------------------------------------------------------------------------

alter table public.students add column if not exists email text;

-- Unique where present, case-insensitive, so one email links to at most
-- one student row. NULL emails (the Phase 1 rows) are unaffected.
create unique index if not exists students_email_unique_idx
  on public.students (lower(email))
  where email is not null;

-- ---------------------------------------------------------------------------
-- handle_new_user(): role is ALWAYS 'student' on signup.
--
-- The old version copied `raw_user_meta_data ->> 'role'` into the
-- profile, so anyone could sign up as a teacher. The new version
-- ignores any role in the metadata entirely and always inserts
-- 'student'. It also links the profile to a pre-created student row
-- with the same email, and marks that student row as owned by the
-- new auth user so the student can read their own row.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role, student_id)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    'student',
    (
      select s.id
      from public.students s
      where s.email is not null
        and lower(s.email) = lower(new.email)
      limit 1
    )
  )
  on conflict (id) do nothing;

  -- Link a pre-existing profile too (e.g. the row was created before
  -- this migration ran and the student signs up later).
  update public.profiles p
  set student_id = s.id
  from public.students s
  where p.id = new.id
    and p.student_id is null
    and s.email is not null
    and lower(s.email) = lower(new.email);

  -- The linked student row now belongs to this auth user.
  update public.students s
  set user_id = new.id
  from public.profiles p
  where p.id = new.id
    and s.id = p.student_id
    and s.user_id is null;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles.role cannot be changed by the signed-in user.
--
-- Layer 1 — RLS policy: the UPDATE policy's WITH CHECK requires the
-- new row's role to equal the role already stored for that user, so a
-- user can update their own display_name but never their role. (The
-- subquery reads the pre-update row: the statement snapshot still
-- holds the old version while the new row is being checked.)
-- Layer 2 — column privilege: UPDATE on the `role` column is revoked
-- from `authenticated` and `anon`, so even a client that bypassed the
-- policy check would be refused by the executor. The `postgres`
-- dashboard role and service_role are unaffected by both layers.
-- ---------------------------------------------------------------------------

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_display_name_only" on public.profiles
  for update using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (
      select p.role from public.profiles p where p.id = auth.uid()
    )
  );

revoke update (role) on public.profiles from authenticated;
revoke update (role) on public.profiles from anon;

-- ---------------------------------------------------------------------------
-- assignments — a teacher assigns a test to students, with a due date.
-- ---------------------------------------------------------------------------

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users (id) on delete cascade,
  test_id uuid not null references public.tests (id) on delete cascade,
  due_date date,
  student_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assignments_teacher_id_idx on public.assignments (teacher_id);
create index if not exists assignments_test_id_idx on public.assignments (test_id);

drop trigger if exists assignments_set_updated_at on public.assignments;
create trigger assignments_set_updated_at
  before update on public.assignments
  for each row execute function public.set_updated_at();

-- Row Level Security — teachers manage only their own assignments.
-- Students have no access to this table: what a student is assigned is
-- shown to them through the teacher's own views, not by reading rows.
alter table public.assignments enable row level security;

drop policy if exists "assignments_teacher_own" on public.assignments;
create policy "assignments_teacher_own" on public.assignments
  for all using (teacher_id = auth.uid())
  with check (teacher_id = auth.uid());

-- Elite Force — parents + teacher feedback + teacher assignments
-- (migration 006).
--
-- Run this whole file once in the Supabase Dashboard -> SQL Editor,
-- after 005_study_plans.sql. It adds the three tables the parent
-- dashboards and teacher feedback need:
-- * `parent_links` — which parent may see which student.
-- * `feedback` — one teacher-written note per row, for one student.
-- * `teacher_assignments` — which students a teacher is assigned to
--   (the per-teacher scope the dashboards use in connected mode; demo
--   mode has no assignments and the demo teacher sees the whole class).
--
-- What changes, and why:
-- * `profiles.role` can now also be 'parent'. 001_init.sql only
--   allowed 'teacher' / 'student', so the admin-only promotion SQL
--   below would fail the check constraint without this widening. The
--   app still never assigns roles itself (see `handle_new_user`).
-- * `handle_new_user()` is NOT changed: it still creates every new
--   profile as 'student', exactly as migration 004 left it. Parent
--   promotion is admin-only, like teacher promotion.
-- * `parent_links` has NO insert/update/delete policy for
--   `authenticated`: linking a parent to a child is done by admin SQL
--   (below) or a teacher admin function, never from the app. Only the
--   service role (which bypasses RLS) and the `postgres` dashboard
--   role can write these rows.
-- * `feedback` inserts are deliberately strict: a teacher may write
--   feedback ONLY for a student assigned to them in
--   `teacher_assignments`, or for a student row they created
--   (`students.created_by = auth.uid()`). There is intentionally NO
--   "any student while you have no assignments yet" fallback — a
--   teacher with no assignments and no created students cannot write
--   feedback until an admin assigns them (teacher assignment SQL
--   below). Reads are: the teacher who wrote it, the student it is
--   about, and a parent linked to that student.
-- * `teacher_assignments` rows belong to the teacher named in the row:
--   a teacher reads/inserts/deletes only their own rows. (An admin
--   assigning students on a teacher's behalf uses the SQL Editor /
--   service role, which bypasses RLS.)
--
-- ---------------------------------------------------------------------------
-- HONEST STATUS: no live Supabase project exists yet, so these
-- policies are code-reviewed only — they have NOT been verified
-- against live Postgres. Apply this migration to a project and check
-- each policy with a real teacher / student / parent login before
-- relying on it.
-- ---------------------------------------------------------------------------
--
-- ---------------------------------------------------------------------------
-- Parent promotion (ADMIN ONLY — run in the SQL Editor as postgres).
--
--   update public.profiles set role = 'parent'
--     where email = 'parent@example.com';
--
-- Demote back to student:
--
--   update public.profiles set role = 'student'
--     where email = 'parent@example.com';
--
-- Never expose this as an app feature: the app has no way to promote
-- anyone, and the trigger below always creates students.
-- ---------------------------------------------------------------------------
--
-- ---------------------------------------------------------------------------
-- Link a parent to a child (ADMIN ONLY — run in the SQL Editor).
-- The parent must already have a profile (signed up, then promoted
-- with the SQL above); the student id is the uuid of the row in
-- public.students.
--
--   insert into public.parent_links (parent_id, student_id)
--     select id, '<student-uuid>'
--       from public.profiles where email = 'parent@example.com';
--
-- Unlink:
--
--   delete from public.parent_links
--     where parent_id = (select id from public.profiles
--                        where email = 'parent@example.com')
--       and student_id = '<student-uuid>';
-- ---------------------------------------------------------------------------
--
-- ---------------------------------------------------------------------------
-- Assign students to a teacher (ADMIN ONLY — run in the SQL Editor;
-- a teacher can also insert their own rows from the app, see the
-- teacher_assignments policy below).
--
--   insert into public.teacher_assignments (teacher_id, student_id)
--     select id, '<student-uuid>'
--       from public.profiles where email = 'teacher@school.in';
--
-- Unassign:
--
--   delete from public.teacher_assignments
--     where teacher_id = (select id from public.profiles
--                         where email = 'teacher@school.in')
--       and student_id = '<student-uuid>';
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- profiles.role — widen the 001 check to include 'parent'.
--
-- 001_init.sql declared the check inline (no explicit name), so
-- Postgres named it `profiles_role_check`. Drop it if present and
-- re-add it with the same name and the wider set; the app still never
-- writes roles (migration 004's update policy + column revoke are
-- untouched).
-- ---------------------------------------------------------------------------

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('teacher', 'student', 'parent'));

-- NOTE (2026-12-12): teacher_assignments is created FIRST in this file.
-- The parent_links and feedback policies below reference it, so the
-- original order (assignments last) failed on a fresh database with
-- "relation public.teacher_assignments does not exist". No live
-- project had applied this migration when it was reordered; the
-- rehearsal in tests/rls-007.test.js covers the fresh-database run.

-- ---------------------------------------------------------------------------
-- teacher_assignments — which students a teacher is assigned to.
-- ---------------------------------------------------------------------------

create table if not exists public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (teacher_id, student_id)
);

create index if not exists teacher_assignments_teacher_id_idx
  on public.teacher_assignments (teacher_id);
create index if not exists teacher_assignments_student_id_idx
  on public.teacher_assignments (student_id);

-- Row Level Security — enabled; a teacher manages only their own rows.
alter table public.teacher_assignments enable row level security;

drop policy if exists "teacher_assignments_teacher_own" on public.teacher_assignments;
create policy "teacher_assignments_teacher_own" on public.teacher_assignments
  for all using (teacher_id = auth.uid())
  with check (teacher_id = auth.uid());

-- ---------------------------------------------------------------------------
-- parent_links — a parent may see a linked child's data.
-- ---------------------------------------------------------------------------

create table if not exists public.parent_links (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid not null references auth.users (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (parent_id, student_id)
);

create index if not exists parent_links_parent_id_idx
  on public.parent_links (parent_id);
create index if not exists parent_links_student_id_idx
  on public.parent_links (student_id);

-- Row Level Security — enabled; reads only, no write policy for
-- `authenticated` (linking is admin-only, see the header). A parent
-- reads only their own rows; a teacher reads the links for students
-- assigned to them.
alter table public.parent_links enable row level security;

drop policy if exists "parent_links_parent_read_own" on public.parent_links;
create policy "parent_links_parent_read_own" on public.parent_links
  for select using (parent_id = auth.uid());

drop policy if exists "parent_links_teacher_read_assigned" on public.parent_links;
create policy "parent_links_teacher_read_assigned" on public.parent_links
  for select using (
    exists (
      select 1
      from public.teacher_assignments ta
      where ta.teacher_id = auth.uid()
        and ta.student_id = parent_links.student_id
    )
  );

-- ---------------------------------------------------------------------------
-- feedback — teacher-written notes about one student.
-- ---------------------------------------------------------------------------

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  teacher_id uuid not null references auth.users (id) on delete cascade,
  teacher_name text not null default '',
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists feedback_student_id_idx
  on public.feedback (student_id);
create index if not exists feedback_teacher_id_idx
  on public.feedback (teacher_id);

-- Row Level Security — enabled; strict writes, three reader groups.
alter table public.feedback enable row level security;

-- A teacher inserts only for students assigned to them, or for a
-- student row they created. No "no assignments yet, write anywhere"
-- fallback: see the header.
drop policy if exists "feedback_teacher_insert" on public.feedback;
create policy "feedback_teacher_insert" on public.feedback
  for insert with check (
    teacher_id = auth.uid()
    and (
      exists (
        select 1
        from public.teacher_assignments ta
        where ta.teacher_id = auth.uid()
          and ta.student_id = student_id
      )
      or exists (
        select 1
        from public.students s
        where s.id = student_id
          and s.created_by = auth.uid()
      )
    )
  );

-- A teacher reads the feedback they wrote.
drop policy if exists "feedback_teacher_read_own" on public.feedback;
create policy "feedback_teacher_read_own" on public.feedback
  for select using (teacher_id = auth.uid());

-- A student reads feedback written about them (their own
-- profiles.student_id).
drop policy if exists "feedback_student_read_own" on public.feedback;
create policy "feedback_student_read_own" on public.feedback
  for select using (
    student_id = (
      select p.student_id
      from public.profiles p
      where p.id = auth.uid()
    )
  );

-- A parent reads feedback written about a linked child.
drop policy if exists "feedback_parent_read_linked" on public.feedback;
create policy "feedback_parent_read_linked" on public.feedback
  for select using (
    exists (
      select 1
      from public.parent_links pl
      where pl.parent_id = auth.uid()
        and pl.student_id = feedback.student_id
    )
  );

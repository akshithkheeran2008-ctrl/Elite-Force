-- Elite Force — migration 007: RLS / grant security hardening.
--
-- Run this whole file once in the Supabase Dashboard -> SQL Editor,
-- after 006_parents_feedback.sql. Migrations 001-006 are NOT edited;
-- this file drops and recreates their policies with stricter versions
-- and fixes table/column privileges. It is written to be re-runnable
-- (policies and constraints are dropped before they are recreated).
--
-- ---------------------------------------------------------------------------
-- HOLES FOUND IN 001-006 (audit 2026-12-12) AND FIXED HERE
-- ---------------------------------------------------------------------------
-- 1. NO ROLE CHECK ANYWHERE. Every "teacher" policy in 001/004/006
--    checked only ownership columns (created_by / teacher_id =
--    auth.uid()), never profiles.role. Any signed-in STUDENT or PARENT
--    could therefore, through the REST API directly:
--      * insert student rows (students.created_by = self), including
--        pre-claiming someone else's students.email before they sign
--        up, or setting students.user_id to an arbitrary account;
--      * insert mistakes / performance_records for ANY student_id
--        (the WITH CHECK was satisfied by created_by = self alone),
--        i.e. write fake marks/mistakes onto another student;
--      * create tests and assignments naming any student_ids.
-- 2. SELF-ASSIGNMENT (the worst one). teacher_assignments allowed
--    INSERT with teacher_id = auth.uid() and no role check, so any
--    signed-in user could assign THEMSELVES to any student. That one
--    insert defeated every policy that trusts teacher_assignments:
--    feedback inserts (006) and parent_links teacher reads (006).
--    Fixed the same way parent_links already worked: assignment rows
--    are ADMIN-WRITTEN ONLY (SQL Editor / service role). The app only
--    ever SELECTs this table (loadTeacherAssignments in store.js), so
--    removing the app's insert path breaks nothing in the app; it does
--    retire 006's "a teacher can also insert their own rows" note.
-- 3. profiles.student_id / profiles.email WERE WRITABLE. 004 froze
--    only `role`. A user could PATCH their own profile's student_id
--    to another student's uuid and then read that student's feedback
--    (feedback_student_read_own trusts profiles.student_id), or
--    rewrite their profile email. Fixed in the UPDATE policy's
--    WITH CHECK (role, email and student_id must all be unchanged)
--    AND with real column privileges (next point).
-- 4. 004's `revoke update (role)` WAS INEFFECTIVE. Supabase's default
--    privileges grant table-level UPDATE to `authenticated`, and a
--    column-level REVOKE does not subtract from a table-level grant.
--    The only way to restrict columns is: revoke the table privilege,
--    then grant it back on named columns. That is done below for
--    every table where a client must never write identity/ownership
--    columns (profiles, students, tests, mistakes,
--    performance_records, assignments, feedback).
-- 5. POLICIES APPLIED TO `public` (anon + authenticated). They were
--    safe only because auth.uid() is null for anon. Every policy is
--    now explicitly TO authenticated, and anon table privileges are
--    revoked outright (defense in depth: RLS is no longer the only
--    thing between the anon key and the data).
-- 6. TRUNCATE / REFERENCES / TRIGGER privileges. Supabase default
--    privileges grant ALL on new public tables to anon and
--    authenticated. RLS does not apply to TRUNCATE. PostgREST does
--    not expose TRUNCATE today, but the privilege should not exist:
--    revoked from authenticated (and anon loses everything), with
--    matching ALTER DEFAULT PRIVILEGES for future tables.
-- 7. handle_new_user() is SECURITY DEFINER with
--    `set search_path = public`; tightened to an empty search_path
--    (every object it touches is already schema-qualified), and
--    EXECUTE on both trigger functions is revoked from
--    public/anon/authenticated (triggers still fire; nobody needs to
--    call these functions directly).
--
-- What was already correct and is preserved: RLS enabled on every
-- table; profiles has no client INSERT policy (trigger-only);
-- ai_interactions and feedback have no UPDATE policy (immutable);
-- parent_links has no client write policy; ai_interactions /
-- custom_topics / study_plans are owner-only; signup always creates
-- a student (004); feedback inserts require assignment/created-by
-- (006) — now additionally require the teacher role, and assignment
-- rows can no longer be self-created (point 2).
--
-- Deliberately NOT done: FORCE ROW LEVEL SECURITY. It would subject
-- the table owner (the `postgres` role used in the SQL Editor) to
-- these policies, which would break every documented admin workflow
-- (promoting a teacher, linking a parent, assigning a teacher —
-- auth.uid() is null in the SQL Editor, so all of those writes would
-- be denied). service_role has BYPASSRLS and would be unaffected
-- either way. Admin SQL staying possible is a requirement, so RLS
-- stays non-forced and the service-role key must simply never ship
-- to the browser (unchanged rule).
--
-- Behaviour change to know about (connected mode only; demo mode is
-- untouched): a teacher may now write mistakes / performance records
-- / assignments / feedback only for students they created or are
-- assigned to by an admin — the same strictness 006 already applied
-- to feedback. A student may log mistakes only for their own linked
-- student row. Teachers additionally gain SELECT on assigned
-- students' rows (students/mistakes/performance_records), which 006's
-- assignment model always implied but 001's created_by-only policies
-- never granted.
--
-- ---------------------------------------------------------------------------
-- HONEST STATUS: no live Supabase project exists yet, so these
-- policies have NOT been verified against live Supabase. They ARE
-- rehearsed against embedded real Postgres (PGlite, Supabase stubs,
-- SET ROLE authenticated/anon) by tests/rls-007.test.js on every
-- test run — that rehearsal caught three defects fixed above
-- (profiles policy recursion, created_by spoofing, re-run policy
-- drops). Still apply 001-007 to a project and check each policy
-- with real teacher / student / parent logins (including the
-- negative cases in SUPABASE_SETUP.md step 7, and
-- supabase/verify-007.sql) before relying on it. Note 006 as
-- shipped fails on a fresh database (forward reference to
-- teacher_assignments); see supabase/RLS_VERIFICATION.md for the
-- preflight until 006 is reordered.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Helper predicates.
--
-- SECURITY DEFINER so policy expressions can read profiles / students
-- / teacher_assignments without RLS recursion (a policy on students
-- that subqueries students under RLS would recurse). Each function
-- answers only a boolean about the CALLER (auth.uid()); none of them
-- returns another user's data. Empty search_path + fully qualified
-- names, per Supabase's security-definer guidance. EXECUTE is
-- granted to authenticated only, because policy expressions are
-- evaluated as the invoking user.
-- ---------------------------------------------------------------------------

create or replace function public.current_user_is_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = 'teacher'
  );
$$;

-- True when the caller is a teacher AND the student is theirs to work
-- with: a student row they created, or one an admin assigned to them
-- in teacher_assignments (which, after this migration, only an admin
-- can write — see hole 2 in the header).
create or replace function public.teacher_can_access_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_user_is_teacher()
    and (
      exists (
        select 1
        from public.students s
        where s.id = p_student_id
          and s.created_by = (select auth.uid())
      )
      or exists (
        select 1
        from public.teacher_assignments ta
        where ta.teacher_id = (select auth.uid())
          and ta.student_id = p_student_id
      )
    );
$$;

-- True when the student row is linked to the caller's own account.
create or replace function public.is_own_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.students s
    where s.id = p_student_id
      and s.user_id = (select auth.uid())
  );
$$;

-- True when the caller's stored profile still has exactly these
-- role/email/student_id values. Exists because the profiles UPDATE
-- policy cannot subquery profiles itself: Postgres detects that as
-- infinite policy recursion and rejects EVERY profile update,
-- including a legitimate display_name change (the 004 policy had
-- this bug; the PGlite rehearsal in tests/rls-007.test.js caught
-- it). SECURITY DEFINER reads the row without RLS, so no recursion.
create or replace function public.own_profile_unchanged(
  p_role text, p_email text, p_student_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.role = p_role
      and p.email = p_email
      and p.student_id is not distinct from p_student_id
  );
$$;

revoke execute on function public.current_user_is_teacher() from public, anon;
revoke execute on function public.teacher_can_access_student(uuid) from public, anon;
revoke execute on function public.is_own_student(uuid) from public, anon;
revoke execute on function public.own_profile_unchanged(text, text, uuid) from public, anon;
grant execute on function public.current_user_is_teacher() to authenticated;
grant execute on function public.teacher_can_access_student(uuid) to authenticated;
grant execute on function public.is_own_student(uuid) to authenticated;
grant execute on function public.own_profile_unchanged(text, text, uuid) to authenticated;

-- Trigger functions: nobody calls these directly. Revoking EXECUTE
-- does not stop triggers from firing.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
alter function public.handle_new_user() set search_path = '';
alter function public.set_updated_at() set search_path = '';

-- ---------------------------------------------------------------------------
-- profiles — read own row; update ONLY display_name.
-- role, email and student_id are frozen by the WITH CHECK and by
-- column privileges below (hole 3 + 4). No insert/delete policy:
-- rows are created by the signup trigger and removed by cascade.
-- ---------------------------------------------------------------------------

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_update_display_name_only" on public.profiles;
create policy "profiles_update_display_name_only" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (
    id = (select auth.uid())
    and public.own_profile_unchanged(role, email, student_id)
  );

-- ---------------------------------------------------------------------------
-- students — teachers manage only students they created; an assigned
-- teacher may read; a student reads only their own linked row.
-- user_id is never client-writable (column privileges below): linking
-- happens only in handle_new_user(). email is insert-only for the
-- teacher pre-create flow (004) and cannot be changed afterwards.
-- ---------------------------------------------------------------------------

drop policy if exists "students_teacher_manage_own" on public.students;
create policy "students_teacher_manage_own" on public.students
  for all to authenticated
  using (
    public.current_user_is_teacher()
    and created_by = (select auth.uid())
  )
  with check (
    public.current_user_is_teacher()
    and created_by = (select auth.uid())
  );

drop policy if exists "students_teacher_select_assigned" on public.students;
create policy "students_teacher_select_assigned" on public.students
  for select to authenticated
  using (public.teacher_can_access_student(id));

drop policy if exists "students_select_own" on public.students;
create policy "students_select_own" on public.students
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- tests — teachers manage only tests they created; a student reads a
-- test only if they have a mistake logged against it.
-- ---------------------------------------------------------------------------

drop policy if exists "tests_teacher_manage_own" on public.tests;
create policy "tests_teacher_manage_own" on public.tests
  for all to authenticated
  using (
    public.current_user_is_teacher()
    and created_by = (select auth.uid())
  )
  with check (
    public.current_user_is_teacher()
    and created_by = (select auth.uid())
  );

drop policy if exists "tests_student_select_linked" on public.tests;
create policy "tests_student_select_linked" on public.tests
  for select to authenticated
  using (
    exists (
      select 1 from public.mistakes m
      where m.test_id = tests.id
        and public.is_own_student(m.student_id)
    )
  );

-- ---------------------------------------------------------------------------
-- mistakes — the write path that mattered most (hole 1).
-- INSERT/UPDATE (WITH CHECK): the row must be about a student the
-- caller may write for — their own linked student row (a student
-- logging their own mistake), or a student a teacher created / is
-- assigned to — and a self-logged row must carry created_by = caller.
-- SELECT/UPDATE/DELETE (USING): rows the caller created about
-- themselves or as a teacher, plus any row about a student the
-- teacher can access. A student can never write another student's
-- row, and nobody can plant rows under someone else's created_by
-- (created_by is also not in the UPDATE column grant below).
-- ---------------------------------------------------------------------------

drop policy if exists "mistakes_teacher_manage_own" on public.mistakes;
drop policy if exists "mistakes_manage_own_or_accessible" on public.mistakes;
create policy "mistakes_manage_own_or_accessible" on public.mistakes
  for all to authenticated
  using (
    public.teacher_can_access_student(student_id)
    or (
      created_by = (select auth.uid())
      and (
        public.is_own_student(student_id)
        or public.current_user_is_teacher()
      )
    )
  )
  with check (
    (
      public.teacher_can_access_student(student_id)
      or (
        created_by = (select auth.uid())
        and public.is_own_student(student_id)
      )
    )
    -- Nobody plants rows under someone else's created_by: the
    -- teacher branch above alone would allow it (caught by the
    -- PGlite rehearsal). Null stays allowed for admin-seeded rows
    -- being edited; the app always sends created_by = caller.
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists "mistakes_student_select_own" on public.mistakes;
create policy "mistakes_student_select_own" on public.mistakes
  for select to authenticated
  using (public.is_own_student(student_id));

-- ---------------------------------------------------------------------------
-- performance_records — same shape as mistakes. (The app does not
-- write this table today; the policy is tightened anyway so a future
-- writer inherits the safe shape, not hole 1.)
-- ---------------------------------------------------------------------------

drop policy if exists "performance_records_teacher_manage_own"
  on public.performance_records;
drop policy if exists "performance_records_manage_accessible"
  on public.performance_records;
create policy "performance_records_manage_accessible"
  on public.performance_records
  for all to authenticated
  using (
    public.teacher_can_access_student(student_id)
    or (
      created_by = (select auth.uid())
      and public.current_user_is_teacher()
    )
  )
  with check (
    public.teacher_can_access_student(student_id)
    and (created_by is null or created_by = (select auth.uid()))
  );

drop policy if exists "performance_records_student_select_own"
  on public.performance_records;
create policy "performance_records_student_select_own"
  on public.performance_records
  for select to authenticated
  using (public.is_own_student(student_id));

-- ---------------------------------------------------------------------------
-- assignments (004) — teacher-only, own rows, and every student_id in
-- the array must be a student that teacher can access. (The array has
-- no foreign keys, so the policy is the only integrity check.)
-- ---------------------------------------------------------------------------

drop policy if exists "assignments_teacher_own" on public.assignments;
create policy "assignments_teacher_own" on public.assignments
  for all to authenticated
  using (
    public.current_user_is_teacher()
    and teacher_id = (select auth.uid())
  )
  with check (
    public.current_user_is_teacher()
    and teacher_id = (select auth.uid())
    and not exists (
      select 1
      from unnest(student_ids) as sid
      where not public.teacher_can_access_student(sid)
    )
  );

-- ---------------------------------------------------------------------------
-- teacher_assignments (006) — ADMIN-WRITTEN ONLY from now on (hole 2).
-- A teacher reads and may delete their own rows; there is deliberately
-- NO insert/update policy for authenticated. Assign with the SQL in
-- SUPABASE_SETUP.md step 6.
-- ---------------------------------------------------------------------------

drop policy if exists "teacher_assignments_teacher_own" on public.teacher_assignments;
drop policy if exists "teacher_assignments_teacher_read_own" on public.teacher_assignments;
create policy "teacher_assignments_teacher_read_own" on public.teacher_assignments
  for select to authenticated
  using (teacher_id = (select auth.uid()));

drop policy if exists "teacher_assignments_teacher_delete_own" on public.teacher_assignments;
create policy "teacher_assignments_teacher_delete_own" on public.teacher_assignments
  for delete to authenticated
  using (teacher_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- parent_links (006) — unchanged shape, now TO authenticated, and the
-- teacher read additionally requires the teacher role (assignments can
-- no longer be self-created, but the role check is free).
-- ---------------------------------------------------------------------------

drop policy if exists "parent_links_parent_read_own" on public.parent_links;
create policy "parent_links_parent_read_own" on public.parent_links
  for select to authenticated
  using (parent_id = (select auth.uid()));

drop policy if exists "parent_links_teacher_read_assigned" on public.parent_links;
create policy "parent_links_teacher_read_assigned" on public.parent_links
  for select to authenticated
  using (
    public.current_user_is_teacher()
    and exists (
      select 1
      from public.teacher_assignments ta
      where ta.teacher_id = (select auth.uid())
        and ta.student_id = parent_links.student_id
    )
  );

-- ---------------------------------------------------------------------------
-- feedback (006) — insert now requires the teacher role explicitly
-- (teacher_can_access_student already implies it, and also covers
-- both of 006's branches: assigned, or student row created by the
-- teacher). Reads unchanged. Still no update/delete policy.
-- ---------------------------------------------------------------------------

drop policy if exists "feedback_teacher_insert" on public.feedback;
create policy "feedback_teacher_insert" on public.feedback
  for insert to authenticated
  with check (
    teacher_id = (select auth.uid())
    and public.teacher_can_access_student(student_id)
  );

drop policy if exists "feedback_teacher_read_own" on public.feedback;
create policy "feedback_teacher_read_own" on public.feedback
  for select to authenticated
  using (teacher_id = (select auth.uid()));

drop policy if exists "feedback_student_read_own" on public.feedback;
create policy "feedback_student_read_own" on public.feedback
  for select to authenticated
  using (
    student_id = (
      select p.student_id
      from public.profiles p
      where p.id = (select auth.uid())
    )
  );

drop policy if exists "feedback_parent_read_linked" on public.feedback;
create policy "feedback_parent_read_linked" on public.feedback
  for select to authenticated
  using (
    exists (
      select 1
      from public.parent_links pl
      where pl.parent_id = (select auth.uid())
        and pl.student_id = feedback.student_id
    )
  );

-- ---------------------------------------------------------------------------
-- Owner-only tables (002 / 003 / 005) — same rules, TO authenticated.
-- ---------------------------------------------------------------------------

drop policy if exists "ai_interactions_select_own" on public.ai_interactions;
create policy "ai_interactions_select_own" on public.ai_interactions
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "ai_interactions_insert_own" on public.ai_interactions;
create policy "ai_interactions_insert_own" on public.ai_interactions
  for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "ai_interactions_delete_own" on public.ai_interactions;
create policy "ai_interactions_delete_own" on public.ai_interactions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Deliberately still NO update policy: logged interactions are immutable.

drop policy if exists "custom_topics_owner_all" on public.custom_topics;
create policy "custom_topics_owner_all" on public.custom_topics
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "study_plans_owner_all" on public.study_plans;
create policy "study_plans_owner_all" on public.study_plans
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Size caps the app already enforces, mirrored in the database so a
-- direct REST call cannot store unbounded text (app caps:
-- feedback.js MAX_FEEDBACK_LENGTH = 500; aiStore.js summary 500 /
-- output 8000; taxonomy names are capped at 40 by the app, 100 here
-- leaves headroom and still bounds abuse).
-- ---------------------------------------------------------------------------

alter table public.feedback
  drop constraint if exists feedback_body_length_check;
alter table public.feedback
  add constraint feedback_body_length_check
  check (char_length(body) between 1 and 500);

alter table public.ai_interactions
  drop constraint if exists ai_interactions_text_length_check;
alter table public.ai_interactions
  add constraint ai_interactions_text_length_check
  check (
    char_length(input_summary) <= 500
    and char_length(output_text) <= 8000
  );

alter table public.custom_topics
  drop constraint if exists custom_topics_name_length_check;
alter table public.custom_topics
  add constraint custom_topics_name_length_check
  check (
    char_length(subject) between 1 and 100
    and char_length(topic) <= 100
  );

-- ---------------------------------------------------------------------------
-- Privileges (holes 4, 5, 6).
--
-- anon: nothing, on any table. The app's unauthenticated state never
-- queries these tables (demo mode is local; connected mode requires
-- sign-in), so this cannot break a legitimate flow.
-- authenticated: no TRUNCATE / REFERENCES / TRIGGER anywhere (RLS
-- does not govern TRUNCATE), and column-level INSERT/UPDATE grants
-- only where identity/ownership columns must stay client-immutable.
-- Column grants below list exactly the columns src/services/store.js
-- writes; defaults (id, created_at, updated_at, user_id) need no
-- privilege when omitted from the INSERT.
-- ---------------------------------------------------------------------------

revoke all on table
  public.profiles,
  public.students,
  public.tests,
  public.mistakes,
  public.performance_records,
  public.ai_interactions,
  public.custom_topics,
  public.assignments,
  public.study_plans,
  public.parent_links,
  public.feedback,
  public.teacher_assignments
  from anon;

revoke truncate, references, trigger on table
  public.profiles,
  public.students,
  public.tests,
  public.mistakes,
  public.performance_records,
  public.ai_interactions,
  public.custom_topics,
  public.assignments,
  public.study_plans,
  public.parent_links,
  public.feedback,
  public.teacher_assignments
  from authenticated;

-- profiles: display_name only (updated_at is set by trigger; granting
-- it too is harmless because the trigger overwrites it).
revoke insert, update, delete on public.profiles from authenticated;
grant update (display_name, updated_at) on public.profiles to authenticated;

-- students: user_id never client-writable; email insert-only.
revoke insert, update on public.students from authenticated;
grant insert (name, grade, email, created_by) on public.students to authenticated;
grant update (name, grade) on public.students to authenticated;

-- tests: created_by insert-only.
revoke insert, update on public.tests from authenticated;
grant insert (name, date, total_marks, created_by) on public.tests to authenticated;
grant update (name, date, total_marks) on public.tests to authenticated;

-- mistakes: created_by and code insert-only (code is the human id the
-- UI edits by; it must not be rewritten after insert).
revoke insert, update on public.mistakes from authenticated;
grant insert (
  code, student_id, test_id, subject, topic, question, marks_lost,
  time_taken_sec, time_allocated_sec, rushed, misread, knew_concept,
  slip, detail, type, created_by
) on public.mistakes to authenticated;
grant update (
  student_id, test_id, subject, topic, question, marks_lost,
  time_taken_sec, time_allocated_sec, rushed, misread, knew_concept,
  slip, detail, type
) on public.mistakes to authenticated;

-- performance_records: created_by insert-only.
revoke insert, update on public.performance_records from authenticated;
grant insert (student_id, test_id, score, total_marks, created_by)
  on public.performance_records to authenticated;
grant update (student_id, test_id, score, total_marks)
  on public.performance_records to authenticated;

-- assignments: teacher_id insert-only.
revoke insert, update on public.assignments from authenticated;
grant insert (teacher_id, test_id, due_date, student_ids)
  on public.assignments to authenticated;
grant update (test_id, due_date, student_ids)
  on public.assignments to authenticated;

-- feedback: immutable once written; insert columns only.
revoke insert, update, delete on public.feedback from authenticated;
grant insert (student_id, teacher_id, teacher_name, body)
  on public.feedback to authenticated;

-- parent_links / teacher_assignments: admin-written (holes 2 and the
-- 006 design). Reads (and teacher_assignments delete-own) stay.
revoke insert, update, delete on public.parent_links from authenticated;
revoke insert, update on public.teacher_assignments from authenticated;

-- ai_interactions: immutable once logged.
revoke update on public.ai_interactions from authenticated;

-- Future tables created by this role (postgres, in the SQL Editor)
-- should not silently re-grant what was just revoked. Note: default
-- privileges apply per creating role; tables created some other way
-- still need their own grants review.
alter default privileges in schema public
  revoke all on tables from anon;
alter default privileges in schema public
  revoke truncate, references, trigger on tables from authenticated;

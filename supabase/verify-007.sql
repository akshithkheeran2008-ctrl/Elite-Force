-- Elite Force — verify migration 007 on a REAL Supabase project.
--
-- Run AFTER 001-007 in Dashboard -> SQL Editor. Everything runs in
-- one transaction and ROLLBACKs at the end: the seed users/students
-- below never persist. The final SELECT prints one row per check,
-- PASS or FAIL. Any FAIL row means do not rely on connected mode
-- until it is understood.
--
-- How it works: the SQL Editor runs as `postgres`, which bypasses
-- RLS, so each check does SET LOCAL ROLE authenticated/anon (the
-- same non-superuser, non-BYPASSRLS roles PostgREST uses) and sets
-- request.jwt.claim.sub / request.jwt.claims, which is exactly what
-- Supabase's auth.uid() reads. Seeding stays as postgres, simulating
-- the documented admin workflows.
--
-- This script is also rehearsed by tests/rls-007.test.js against
-- embedded Postgres, so its SQL is known to execute. That rehearsal
-- is NOT a substitute for running it here: only this run proves the
-- real project's roles, grants and auth schema behave the same.
--
-- If the auth.users seed insert fails on your project (auth schema
-- differences), that is a script-setup failure, not an RLS result:
-- create the five users via Dashboard -> Authentication instead,
-- then substitute their UUIDs below.

begin;

create temp table verify_results (check_name text, result text)
  on commit drop;
grant select, insert on verify_results to authenticated, anon;

-- Seed: teacher T1 assigned to student A; T2 created B and D;
-- ST1 linked to A; ST2 linked to B; parent P1 linked to A.
insert into auth.users (id, email) values
  ('91111111-1111-1111-1111-111111111111', 'verify-t1@example.invalid'),
  ('92222222-2222-2222-2222-222222222222', 'verify-t2@example.invalid'),
  ('93333333-3333-3333-3333-333333333333', 'verify-st1@example.invalid'),
  ('94444444-4444-4444-4444-444444444444', 'verify-st2@example.invalid'),
  ('95555555-5555-5555-5555-555555555555', 'verify-p1@example.invalid');

insert into public.students (id, user_id, name, created_by) values
  ('f1111111-1111-1111-1111-111111111111',
   '93333333-3333-3333-3333-333333333333', 'Verify A',
   '92222222-2222-2222-2222-222222222222'),
  ('f2222222-2222-2222-2222-222222222222',
   '94444444-4444-4444-4444-444444444444', 'Verify B',
   '92222222-2222-2222-2222-222222222222'),
  ('f3333333-3333-3333-3333-333333333333', null, 'Verify D',
   '92222222-2222-2222-2222-222222222222');

update public.profiles set role = 'teacher'
  where id in ('91111111-1111-1111-1111-111111111111',
               '92222222-2222-2222-2222-222222222222');
update public.profiles set role = 'parent'
  where id = '95555555-5555-5555-5555-555555555555';
update public.profiles
  set student_id = 'f1111111-1111-1111-1111-111111111111'
  where id = '93333333-3333-3333-3333-333333333333';
update public.profiles
  set student_id = 'f2222222-2222-2222-2222-222222222222'
  where id = '94444444-4444-4444-4444-444444444444';

insert into public.teacher_assignments (teacher_id, student_id) values
  ('91111111-1111-1111-1111-111111111111',
   'f1111111-1111-1111-1111-111111111111');
insert into public.parent_links (parent_id, student_id) values
  ('95555555-5555-5555-5555-555555555555',
   'f1111111-1111-1111-1111-111111111111');
insert into public.mistakes
  (code, student_id, subject, topic, marks_lost, time_taken_sec, type, created_by)
values
  ('V-A1', 'f1111111-1111-1111-1111-111111111111', 'Mathematics', 'Algebra',
   2, 60, 'careless', '93333333-3333-3333-3333-333333333333'),
  ('V-B1', 'f2222222-2222-2222-2222-222222222222', 'Mathematics', 'Algebra',
   3, 60, 'conceptual', '94444444-4444-4444-4444-444444444444');
insert into public.feedback (student_id, teacher_id, body) values
  ('f1111111-1111-1111-1111-111111111111',
   '91111111-1111-1111-1111-111111111111', 'Verify feedback A'),
  ('f2222222-2222-2222-2222-222222222222',
   '92222222-2222-2222-2222-222222222222', 'Verify feedback B');

-- Canary + (iii): student ST1 sees own mistake, not ST2's. If this
-- FAILs, RLS is not biting at all and no other row means anything.
do $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub',
    '93333333-3333-3333-3333-333333333333', true);
  perform set_config('request.jwt.claims',
    '{"sub":"93333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
  execute 'set local role authenticated';
  select count(*) into n from public.mistakes where code in ('V-A1', 'V-B1');
  insert into verify_results values (
    'canary+(iii) student reads only own mistakes',
    case when n = 1 then 'PASS' else 'FAIL: saw ' || n || ' of 2 seeded mistakes' end);
  execute 'reset role';
end $$;

-- (i) student cannot self-assign in teacher_assignments.
do $$
begin
  perform set_config('request.jwt.claim.sub',
    '93333333-3333-3333-3333-333333333333', true);
  perform set_config('request.jwt.claims',
    '{"sub":"93333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    insert into public.teacher_assignments (teacher_id, student_id) values
      ('93333333-3333-3333-3333-333333333333',
       'f2222222-2222-2222-2222-222222222222');
    insert into verify_results values
      ('(i) student self-assign blocked', 'FAIL: insert succeeded');
  exception when others then
    insert into verify_results values
      ('(i) student self-assign blocked', 'PASS: ' || sqlerrm);
  end;
  execute 'reset role';
end $$;

-- (ii) student cannot insert a mistake for another student.
do $$
begin
  perform set_config('request.jwt.claim.sub',
    '93333333-3333-3333-3333-333333333333', true);
  perform set_config('request.jwt.claims',
    '{"sub":"93333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    insert into public.mistakes
      (code, student_id, subject, topic, marks_lost, time_taken_sec, type, created_by)
    values ('V-X1', 'f2222222-2222-2222-2222-222222222222',
            'Mathematics', 'Algebra', 2, 60, 'careless',
            '93333333-3333-3333-3333-333333333333');
    insert into verify_results values
      ('(ii) cross-student mistake insert blocked', 'FAIL: insert succeeded');
  exception when others then
    insert into verify_results values
      ('(ii) cross-student mistake insert blocked', 'PASS: ' || sqlerrm);
  end;
  execute 'reset role';
end $$;

-- (iv) teacher T1 cannot write feedback for unassigned student D.
do $$
begin
  perform set_config('request.jwt.claim.sub',
    '91111111-1111-1111-1111-111111111111', true);
  perform set_config('request.jwt.claims',
    '{"sub":"91111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    insert into public.feedback (student_id, teacher_id, body) values
      ('f3333333-3333-3333-3333-333333333333',
       '91111111-1111-1111-1111-111111111111', 'should fail');
    insert into verify_results values
      ('(iv) teacher unassigned feedback blocked', 'FAIL: insert succeeded');
  exception when others then
    insert into verify_results values
      ('(iv) teacher unassigned feedback blocked', 'PASS: ' || sqlerrm);
  end;
  execute 'reset role';
end $$;

-- (v) anon cannot read app tables.
do $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
  begin
    select count(*) into n from public.mistakes;
    insert into verify_results values
      ('(v) anon select blocked', 'FAIL: select returned ' || n || ' rows');
  exception when others then
    insert into verify_results values
      ('(v) anon select blocked', 'PASS: ' || sqlerrm);
  end;
  execute 'reset role';
end $$;

-- (vi) profile owner cannot change own role; display_name works.
do $$
begin
  perform set_config('request.jwt.claim.sub',
    '93333333-3333-3333-3333-333333333333', true);
  perform set_config('request.jwt.claims',
    '{"sub":"93333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    update public.profiles set role = 'teacher'
      where id = '93333333-3333-3333-3333-333333333333';
    insert into verify_results values
      ('(vi) owner role update blocked', 'FAIL: update succeeded');
  exception when others then
    insert into verify_results values
      ('(vi) owner role update blocked', 'PASS: ' || sqlerrm);
  end;
  begin
    update public.profiles set display_name = 'Verify Student'
      where id = '93333333-3333-3333-3333-333333333333';
    insert into verify_results values
      ('(vi) owner display_name update works', 'PASS');
  exception when others then
    insert into verify_results values
      ('(vi) owner display_name update works', 'FAIL: ' || sqlerrm);
  end;
  execute 'reset role';
end $$;

-- (vii) parent P1 reads only linked child's feedback.
do $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub',
    '95555555-5555-5555-5555-555555555555', true);
  perform set_config('request.jwt.claims',
    '{"sub":"95555555-5555-5555-5555-555555555555","role":"authenticated"}', true);
  execute 'set local role authenticated';
  select count(*) into n from public.feedback
    where body in ('Verify feedback A', 'Verify feedback B');
  insert into verify_results values (
    '(vii) parent reads only linked child feedback',
    case when n = 1 then 'PASS' else 'FAIL: saw ' || n || ' of 2 feedback rows' end);
  execute 'reset role';
end $$;

-- (viii) legitimate flows: student logs own mistake; assigned
-- teacher writes feedback.
do $$
begin
  perform set_config('request.jwt.claim.sub',
    '93333333-3333-3333-3333-333333333333', true);
  perform set_config('request.jwt.claims',
    '{"sub":"93333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    insert into public.mistakes
      (code, student_id, subject, topic, marks_lost, time_taken_sec, type, created_by)
    values ('V-A2', 'f1111111-1111-1111-1111-111111111111',
            'Science', 'Optics', 1, 60, 'careless',
            '93333333-3333-3333-3333-333333333333');
    insert into verify_results values
      ('(viii) student inserts own mistake', 'PASS');
  exception when others then
    insert into verify_results values
      ('(viii) student inserts own mistake', 'FAIL: ' || sqlerrm);
  end;
  execute 'reset role';

  perform set_config('request.jwt.claim.sub',
    '91111111-1111-1111-1111-111111111111', true);
  perform set_config('request.jwt.claims',
    '{"sub":"91111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
  execute 'set local role authenticated';
  begin
    insert into public.feedback (student_id, teacher_id, body) values
      ('f1111111-1111-1111-1111-111111111111',
       '91111111-1111-1111-1111-111111111111', 'Verify legit feedback');
    insert into verify_results values
      ('(viii) teacher feedback for assigned student', 'PASS');
  exception when others then
    insert into verify_results values
      ('(viii) teacher feedback for assigned student', 'FAIL: ' || sqlerrm);
  end;
  execute 'reset role';
end $$;

select check_name, result from verify_results;

rollback;

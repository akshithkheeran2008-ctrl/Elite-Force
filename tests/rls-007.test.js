// @vitest-environment node
//
// Migration 007 rehearsal against a real (embedded WASM) Postgres.
//
// This is NOT live-Supabase verification: there is no Supabase project
// yet. It proves the SQL in supabase/migrations/001-007 behaves as
// claimed when run, in order, on genuine Postgres with faithful
// Supabase stubs:
//   * auth schema + auth.users + auth.uid() reading the same
//     request.jwt.claim.sub setting Supabase's auth.uid() reads;
//   * anon / authenticated / service_role roles, service_role with
//     BYPASSRLS exactly as Supabase provisions it;
//   * Supabase's default privileges (ALL on new public tables to
//     anon + authenticated, EXECUTE on new functions) — migration
//     007's grant revocations are only meaningful against those
//     defaults, so the stub must reproduce them or the test would
//     pass vacuously.
//
// Behaviour checks run as SET ROLE authenticated / anon (neither is
// superuser, neither has BYPASSRLS), never as the table owner, which
// would bypass RLS and make every assertion meaningless. The canary
// test proves RLS actually bites before any other check is trusted.
//
// Seeding runs as the owner/superuser, simulating the admin SQL
// Editor path (promote teacher/parent, assign teacher, link parent)
// that SUPABASE_SETUP.md documents.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations');

const T1 = '11111111-1111-1111-1111-111111111111'; // teacher, assigned to A, created C
const T2 = '22222222-2222-2222-2222-222222222222'; // teacher, created B and D
const ST1 = '33333333-3333-3333-3333-333333333333'; // student, linked to A
const ST2 = '44444444-4444-4444-4444-444444444444'; // student, linked to B
const P1 = '55555555-5555-5555-5555-555555555555'; // parent, linked to A

const A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; // ST1's row, assigned to T1
const B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; // ST2's row, created by T2
const C = 'cccccccc-cccc-cccc-cccc-cccccccccccc'; // created by T1, no login
const D = 'dddddddd-dddd-dddd-dddd-dddddddddddd'; // created by T2, unassigned for T1
const TEST1 = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';

const APP_TABLES = [
  'profiles', 'students', 'tests', 'mistakes', 'performance_records',
  'ai_interactions', 'custom_topics', 'assignments', 'study_plans',
  'parent_links', 'feedback', 'teacher_assignments'
];

let db;

async function asRole(role, uid, fn) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
  try {
    return await fn();
  } finally {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

const asUser = (uid, fn) => asRole('authenticated', uid, fn);
const asAnon = (fn) => asRole('anon', null, fn);

// Run a statement, returning { ok, rows } or { ok: false, message }.
async function attempt(sql, params = []) {
  try {
    const res = await db.query(sql, params);
    return { ok: true, rows: res.rows, affectedRows: res.affectedRows };
  } catch (err) {
    return { ok: false, message: String(err.message || err) };
  }
}

const MISTAKE_SQL =
  'insert into public.mistakes (code, student_id, subject, topic, marks_lost,' +
  ' time_taken_sec, type, created_by) values ($1, $2, $3, $4, 2, 60, $5, $6)';

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;

  // --- Supabase stubs -------------------------------------------------
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      raw_user_meta_data jsonb not null default '{}'::jsonb
    );
    create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    -- Supabase default privileges for objects created in public.
    alter default privileges in schema public
      grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public
      grant all on sequences to anon, authenticated, service_role;
    alter default privileges in schema public
      grant execute on functions to anon, authenticated, service_role;
  `);

  // --- Migrations 001-007, in order, exactly as shipped ---------------
  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  expect(files).toHaveLength(7);
  for (const file of files) {
    // Verbatim, in order, on a fresh database. (006 originally created
    // teacher_assignments after the parent_links/feedback policies that
    // reference it and could not run fresh; reordered 2026-12-12 before
    // any live project applied it.)
    await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }

  // --- Seed (admin/SQL-Editor simulation) -----------------------------
  await db.query(
    `insert into auth.users (id, email) values
       ($1,'t1@school.in'),($2,'t2@school.in'),($3,'st1@school.in'),
       ($4,'st2@school.in'),($5,'p1@example.com')`,
    [T1, T2, ST1, ST2, P1]
  );
  // Signup trigger must have created student profiles for everyone.
  await db.query(
    `insert into public.students (id, user_id, name, grade, created_by) values
       ($1,$5,'Student A','10',$6),($2,$7,'Student B','10',$6),
       ($3,null,'Student C','10',$8),($4,null,'Student D','10',$6)`,
    [A, B, C, D, ST1, T2, ST2, T1]
  );
  await db.query("update public.profiles set role='teacher' where id in ($1,$2)", [T1, T2]);
  await db.query("update public.profiles set role='parent' where id=$1", [P1]);
  await db.query('update public.profiles set student_id=$1 where id=$2', [A, ST1]);
  await db.query('update public.profiles set student_id=$1 where id=$2', [B, ST2]);
  await db.query('insert into public.teacher_assignments (teacher_id, student_id) values ($1,$2)', [T1, A]);
  await db.query('insert into public.parent_links (parent_id, student_id) values ($1,$2)', [P1, A]);
  await db.query(
    'insert into public.tests (id, name, total_marks, created_by) values ($1,$2,80,$3)',
    [TEST1, 'Pre-Board', T1]
  );
  await db.query(
    `insert into public.mistakes
       (code, student_id, test_id, subject, topic, marks_lost, time_taken_sec, type, created_by)
     values
       ('M-A1',$1,$4,'Mathematics','Algebra',2,60,'careless',$5),
       ('M-B1',$2,null,'Mathematics','Algebra',3,60,'conceptual',$6),
       ('M-C1',$3,null,'Science','Optics',1,60,'misreading',$7)`,
    [A, B, C, TEST1, ST1, ST2, T1]
  );
  await db.query(
    `insert into public.feedback (student_id, teacher_id, teacher_name, body) values
       ($1,$3,'Teacher One','Good progress'),($2,$4,'Teacher Two','Needs work')`,
    [A, B, T1, T2]
  );
}, 60000);

afterAll(async () => {
  await db?.close();
});

describe('canary: RLS actually bites in this harness', () => {
  it('migrations 001-007 ran verbatim on a fresh database', async () => {
    const res = await db.query(
      `select count(*)::int as n from information_schema.tables
       where table_schema = 'public'`
    );
    expect(res.rows[0].n).toBeGreaterThanOrEqual(12);
  });

  it('checks run as a non-superuser, non-BYPASSRLS role', async () => {
    const rows = await asUser(ST1, async () => {
      const res = await db.query(
        `select current_user as who,
                (select rolsuper from pg_roles where rolname = current_user) as super,
                (select rolbypassrls from pg_roles where rolname = current_user) as bypass,
                auth.uid() as uid`
      );
      return res.rows;
    });
    expect(rows[0]).toMatchObject({ who: 'authenticated', super: false, bypass: false, uid: ST1 });
  });

  it('the same query sees all rows as owner but only own rows as a student', async () => {
    const owner = await db.query('select code from public.mistakes order by code');
    expect(owner.rows.map((r) => r.code)).toEqual(['M-A1', 'M-B1', 'M-C1']);
    const mine = await asUser(ST1, async () =>
      (await db.query('select code from public.mistakes order by code')).rows
    );
    expect(mine.map((r) => r.code)).toEqual(['M-A1']);
  });
});

describe('(i) no self-assignment', () => {
  it('a student cannot insert into teacher_assignments', async () => {
    const res = await asUser(ST1, () =>
      attempt('insert into public.teacher_assignments (teacher_id, student_id) values ($1,$2)', [ST1, B])
    );
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/permission denied|row-level security/i);
  });

  it('a teacher cannot self-assign either (admin-written only)', async () => {
    const res = await asUser(T1, () =>
      attempt('insert into public.teacher_assignments (teacher_id, student_id) values ($1,$2)', [T1, D])
    );
    expect(res.ok).toBe(false);
  });

  it('a parent cannot insert a parent_link', async () => {
    const res = await asUser(P1, () =>
      attempt('insert into public.parent_links (parent_id, student_id) values ($1,$2)', [P1, B])
    );
    expect(res.ok).toBe(false);
  });
});

describe('(ii)+(iii) cross-student writes and reads are blocked', () => {
  it('a student cannot insert a mistake for another student', async () => {
    const res = await asUser(ST1, () =>
      attempt(MISTAKE_SQL, ['M-X1', B, 'Mathematics', 'Algebra', 'careless', ST1])
    );
    expect(res.ok).toBe(false);
    expect(res.message).toMatch(/row-level security/i);
  });

  it('a student cannot read another student\'s mistakes, row, or feedback', async () => {
    const seen = await asUser(ST1, async () => ({
      mistakes: (await db.query('select code from public.mistakes where student_id=$1', [B])).rows,
      student: (await db.query('select id from public.students where id=$1', [B])).rows,
      feedback: (await db.query('select body from public.feedback where student_id=$1', [B])).rows,
      ownFeedback: (await db.query('select body from public.feedback where student_id=$1', [A])).rows
    }));
    expect(seen.mistakes).toEqual([]);
    expect(seen.student).toEqual([]);
    expect(seen.feedback).toEqual([]);
    expect(seen.ownFeedback).toHaveLength(1);
  });

  it('a student cannot update or delete another student\'s mistake', async () => {
    const res = await asUser(ST1, async () => ({
      upd: await attempt("update public.mistakes set subject='Hacked' where code='M-B1'"),
      del: await attempt("delete from public.mistakes where code='M-B1'")
    }));
    expect(res.upd.affectedRows ?? 0).toBe(0);
    expect(res.del.affectedRows ?? 0).toBe(0);
  });

  it('a student/parent cannot create student rows, tests, or assignments (role check)', async () => {
    for (const uid of [ST1, P1]) {
      const res = await asUser(uid, async () => ({
        student: await attempt(
          'insert into public.students (name, created_by) values ($1,$2)', ['Fake', uid]),
        test: await attempt(
          'insert into public.tests (name, created_by) values ($1,$2)', ['Fake', uid]),
        assignment: await attempt(
          'insert into public.assignments (teacher_id, test_id, student_ids) values ($1,$2,$3)',
          [uid, TEST1, [A]])
      }));
      expect(res.student.ok).toBe(false);
      expect(res.test.ok).toBe(false);
      expect(res.assignment.ok).toBe(false);
    }
  });
});

describe('(iv) teacher writes only for assigned/created students', () => {
  it('teacher cannot write a mistake, feedback, or assignment for an unassigned student', async () => {
    const res = await asUser(T1, async () => ({
      mistake: await attempt(MISTAKE_SQL, ['M-X2', D, 'Science', 'Optics', 'careless', T1]),
      feedback: await attempt(
        'insert into public.feedback (student_id, teacher_id, body) values ($1,$2,$3)',
        [D, T1, 'hello']),
      assignment: await attempt(
        'insert into public.assignments (teacher_id, test_id, student_ids) values ($1,$2,$3)',
        [T1, TEST1, [D]]),
      perf: await attempt(
        'insert into public.performance_records (student_id, score, total_marks, created_by)' +
        ' values ($1, 10, 80, $2)', [D, T1])
    }));
    expect(res.mistake.ok).toBe(false);
    expect(res.feedback.ok).toBe(false);
    expect(res.assignment.ok).toBe(false);
    expect(res.perf.ok).toBe(false);
  });

  it('teacher cannot read unassigned students or their mistakes', async () => {
    const seen = await asUser(T1, async () => ({
      students: (await db.query('select id from public.students order by name')).rows.map((r) => r.id),
      mistakes: (await db.query('select code from public.mistakes order by code')).rows.map((r) => r.code)
    }));
    expect(seen.students).toEqual([A, C]);
    expect(seen.mistakes).toEqual(['M-A1', 'M-C1']);
  });

  it('teacher cannot plant rows under another user\'s created_by', async () => {
    const res = await asUser(T1, async () => ({
      mistake: await attempt(MISTAKE_SQL, ['M-X3', A, 'Mathematics', 'Algebra', 'careless', T2]),
      perf: await attempt(
        'insert into public.performance_records (student_id, score, total_marks, created_by)' +
        ' values ($1, 10, 80, $2)', [A, T2])
    }));
    expect(res.mistake.ok).toBe(false);
    expect(res.perf.ok).toBe(false);
  });

  it('assigned teacher reads parent links for assigned students only', async () => {
    const t1 = await asUser(T1, async () =>
      (await db.query('select student_id from public.parent_links')).rows);
    const t2 = await asUser(T2, async () =>
      (await db.query('select student_id from public.parent_links')).rows);
    expect(t1).toEqual([{ student_id: A }]);
    expect(t2).toEqual([]);
  });
});

describe('(v) anon has no access to app tables', () => {
  it('anon cannot SELECT or INSERT any app table', async () => {
    const results = await asAnon(async () => {
      const out = {};
      for (const table of APP_TABLES) {
        out[table] = {
          select: await attempt(`select * from public.${table} limit 1`),
          insert: await attempt(`insert into public.${table} default values`)
        };
      }
      return out;
    });
    for (const table of APP_TABLES) {
      expect(results[table].select.ok, `${table} select`).toBe(false);
      expect(results[table].select.message).toMatch(/permission denied/i);
      expect(results[table].insert.ok, `${table} insert`).toBe(false);
    }
  });

  it('anon cannot call the helper functions; authenticated gets truthful answers', async () => {
    const anonRes = await asAnon(() => attempt('select public.current_user_is_teacher() as v'));
    expect(anonRes.ok).toBe(false);
    const teacher = await asUser(T1, async () =>
      (await db.query('select public.current_user_is_teacher() as v')).rows[0].v);
    const student = await asUser(ST1, async () =>
      (await db.query('select public.current_user_is_teacher() as v')).rows[0].v);
    expect(teacher).toBe(true);
    expect(student).toBe(false);
  });
});

describe('(vi) profile identity columns are not owner-writable', () => {
  it('owner cannot UPDATE own role, email, or student_id', async () => {
    const res = await asUser(ST1, async () => ({
      role: await attempt("update public.profiles set role='teacher' where id=$1", [ST1]),
      email: await attempt("update public.profiles set email='x@y.in' where id=$1", [ST1]),
      studentId: await attempt('update public.profiles set student_id=$1 where id=$2', [B, ST1])
    }));
    expect(res.role.ok).toBe(false);
    expect(res.email.ok).toBe(false);
    expect(res.studentId.ok).toBe(false);
  });

  it('owner CAN update display_name, and cannot touch another profile', async () => {
    const res = await asUser(ST1, async () => ({
      own: await attempt("update public.profiles set display_name='Student One' where id=$1", [ST1]),
      other: await attempt("update public.profiles set display_name='Hacked' where id=$1", [ST2]),
      readOther: (await db.query('select id from public.profiles where id=$1', [ST2])).rows
    }));
    expect(res.own.ok, res.own.message).toBe(true);
    expect(res.own.affectedRows).toBe(1);
    expect(res.other.affectedRows ?? 0).toBe(0);
    expect(res.readOther).toEqual([]);
  });
});

describe('(vii) parent reads only the linked child', () => {
  it('parent sees linked feedback and link row, nothing about other students', async () => {
    const seen = await asUser(P1, async () => ({
      feedback: (await db.query('select student_id, body from public.feedback')).rows,
      links: (await db.query('select student_id from public.parent_links')).rows,
      mistakes: (await db.query('select code from public.mistakes')).rows,
      students: (await db.query('select id from public.students')).rows
    }));
    expect(seen.feedback).toEqual([{ student_id: A, body: 'Good progress' }]);
    expect(seen.links).toEqual([{ student_id: A }]);
    // By 006 design parents get feedback only, not raw mistakes/students.
    expect(seen.mistakes).toEqual([]);
    expect(seen.students).toEqual([]);
  });
});

describe('(viii) legitimate flows still work', () => {
  it('student inserts and updates their own mistake; cannot move it to another student', async () => {
    const res = await asUser(ST1, async () => ({
      insert: await attempt(MISTAKE_SQL, ['M-A2', A, 'Science', 'Optics', 'careless', ST1]),
      update: await attempt("update public.mistakes set topic='Light' where code='M-A2'"),
      move: await attempt("update public.mistakes set student_id=$1 where code='M-A2'", [B]),
      recode: await attempt("update public.mistakes set code='M-Z9' where code='M-A2'")
    }));
    expect(res.insert.ok).toBe(true);
    expect(res.update.affectedRows).toBe(1);
    expect(res.move.ok).toBe(false);
    expect(res.recode.ok).toBe(false); // code is insert-only (column grant)
  });

  it('teacher writes mistake + feedback + assignment for assigned/created students', async () => {
    const res = await asUser(T1, async () => ({
      mistakeAssigned: await attempt(MISTAKE_SQL, ['M-A3', A, 'Mathematics', 'Algebra', 'careless', T1]),
      mistakeCreated: await attempt(MISTAKE_SQL, ['M-C2', C, 'Science', 'Optics', 'careless', T1]),
      feedback: await attempt(
        'insert into public.feedback (student_id, teacher_id, teacher_name, body) values ($1,$2,$3,$4)',
        [A, T1, 'Teacher One', 'Keep going']),
      assignment: await attempt(
        'insert into public.assignments (teacher_id, test_id, student_ids) values ($1,$2,$3)',
        [T1, TEST1, [A, C]]),
      newStudent: await attempt(
        'insert into public.students (name, grade, email, created_by) values ($1,$2,$3,$4)',
        ['Student E', '10', 'e@school.in', T1])
    }));
    expect(res.mistakeAssigned.ok).toBe(true);
    expect(res.mistakeCreated.ok).toBe(true);
    expect(res.feedback.ok).toBe(true);
    expect(res.assignment.ok).toBe(true);
    expect(res.newStudent.ok).toBe(true);
  });

  it('student reads a test only when they have a mistake against it', async () => {
    const st1 = await asUser(ST1, async () =>
      (await db.query('select id from public.tests')).rows.map((r) => r.id));
    const st2 = await asUser(ST2, async () =>
      (await db.query('select id from public.tests')).rows.map((r) => r.id));
    expect(st1).toEqual([TEST1]);
    expect(st2).toEqual([]);
  });

  it('owner-only tables stay owner-only and immutable where claimed', async () => {
    const res = await asUser(ST1, async () => ({
      aiInsert: await attempt(
        "insert into public.ai_interactions (user_id, task, input_summary, output_text)" +
        " values ($1,'tutor','q','a')", [ST1]),
      aiUpdate: await attempt("update public.ai_interactions set output_text='edited'"),
      topicInsert: await attempt(
        'insert into public.custom_topics (user_id, subject, topic) values ($1,$2,$3)',
        [ST1, 'Mathematics', 'Surds'])
    }));
    expect(res.aiInsert.ok).toBe(true);
    expect(res.aiUpdate.ok).toBe(false);
    expect(res.topicInsert.ok).toBe(true);
    const other = await asUser(ST2, async () => ({
      ai: (await db.query('select id from public.ai_interactions')).rows,
      topics: (await db.query('select id from public.custom_topics')).rows
    }));
    expect(other.ai).toEqual([]);
    expect(other.topics).toEqual([]);
  });

  it('size caps and TRUNCATE revocation bite', async () => {
    const res = await asUser(T1, async () => ({
      longFeedback: await attempt(
        'insert into public.feedback (student_id, teacher_id, body) values ($1,$2,$3)',
        [A, T1, 'x'.repeat(501)]),
      truncate: await attempt('truncate public.mistakes')
    }));
    expect(res.longFeedback.ok).toBe(false);
    expect(res.longFeedback.message).toMatch(/feedback_body_length_check/);
    expect(res.truncate.ok).toBe(false);
    expect(res.truncate.message).toMatch(/permission denied/i);
  });

  it('signup always creates a student and links a pre-created student row by email', async () => {
    const NEW = '66666666-6666-6666-6666-666666666666';
    await db.query(
      `insert into auth.users (id, email, raw_user_meta_data)
       values ($1, 'e@school.in', '{"role":"teacher","display_name":"E"}'::jsonb)`,
      [NEW]
    );
    const profile = (await db.query(
      'select role, student_id from public.profiles where id=$1', [NEW])).rows[0];
    expect(profile.role).toBe('student');
    expect(profile.student_id).not.toBeNull();
    const student = (await db.query(
      'select user_id from public.students where id=$1', [profile.student_id])).rows[0];
    expect(student.user_id).toBe(NEW);
  });
});

describe('supabase/verify-007.sql (the real-project script) rehearses clean', () => {
  it('every check in verify-007.sql reports PASS and it rolls back', async () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'verify-007.sql'), 'utf8');
    const results = await db.exec(sql);
    const rows = results.flatMap((r) => r.rows ?? []).filter((r) => r.check_name);
    expect(rows.length).toBeGreaterThanOrEqual(9);
    for (const row of rows) {
      expect(row.result, row.check_name).toMatch(/^PASS/);
    }
    // Rollback really happened: no verify seed persists.
    const left = await db.query(
      "select count(*)::int as n from auth.users where email like 'verify-%'");
    expect(left.rows[0].n).toBe(0);
  });
});

describe('migration 007 is re-runnable as its header claims', () => {
  it('applying 007 a second time succeeds and checks still bite', async () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '007_security_hardening.sql'), 'utf8');
    await db.exec(sql);
    const res = await asUser(ST1, () =>
      attempt('insert into public.teacher_assignments (teacher_id, student_id) values ($1,$2)', [ST1, B])
    );
    expect(res.ok).toBe(false);
  });
});

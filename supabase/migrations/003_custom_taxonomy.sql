-- Elite Force — custom subject/topic taxonomy (migration 003).
--
-- Run this whole file once in the Supabase Dashboard -> SQL Editor,
-- after 001_init.sql. It adds the per-user taxonomy behind "Add subject"
-- / "Add topic" in the mistake form.
--
-- Design notes:
-- * One row per (user, subject, topic). A custom SUBJECT with no topics
--   yet is stored as a row with topic = '' — the subject exists (it
--   shows in the subject list) but has no selectable topic until one is
--   added. The app never treats '' as a real topic.
-- * Custom topics can also extend a seeded subject (e.g. a teacher's own
--   'Surds' under Mathematics): the subject column holds the seeded name
--   and the row is still owned by that user only.
-- * Ownership is the user who created the row (user_id = auth.uid()).
--   Nobody can read, insert, update or delete another user's rows.
--   The service-role key bypasses RLS entirely, so no policy is ever
--   written for it — and that key must NEVER appear in frontend code.

-- ---------------------------------------------------------------------------
-- Table
-- ---------------------------------------------------------------------------

create table if not exists public.custom_topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  subject text not null,
  topic text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, subject, topic)
);

create index if not exists custom_topics_user_id_idx on public.custom_topics (user_id);
create index if not exists custom_topics_subject_idx on public.custom_topics (subject);

-- ---------------------------------------------------------------------------
-- Row Level Security — owner-only read/write.
-- ---------------------------------------------------------------------------

alter table public.custom_topics enable row level security;

drop policy if exists "custom_topics_owner_all" on public.custom_topics;
create policy "custom_topics_owner_all" on public.custom_topics
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

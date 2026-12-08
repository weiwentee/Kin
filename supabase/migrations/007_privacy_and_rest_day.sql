-- Kin: privacy panel (keep-for setting + access log) and the helper's rest day.
-- Run once in Supabase > SQL Editor, after 006.
-- The app still works before this is run; the new settings just use their defaults.

-- 1. Settings on the senior's record
alter table public.patients
  add column if not exists retention_days smallint not null default 7
    check (retention_days in (7, 14, 30)),        -- notes, dose records and photos older than this are deleted
  add column if not exists helper_rest_days smallint[] not null default '{}';  -- 1 = Monday ... 7 = Sunday

-- 2. Access log: who opened a photo or voice note, made a summary, or deleted old data.
--    Append-only: anyone in the circle can add a line as themselves, nobody can edit or delete one.
--    (The server's clean-up removes lines older than 30 days.)
create table if not exists public.access_log (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete set null,   -- null = done automatically by Kin
  action      text not null check (action in
                ('view_photo', 'view_label', 'play_voice', 'make_summary', 'delete_old', 'auto_delete')),
  target_id   text,          -- which file or record, never its contents
  detail      text,          -- e.g. "Deleted 3 notes, 2 photos"
  at          timestamptz not null default now()
);

create index if not exists access_log_patient_at on public.access_log (patient_id, at desc);

alter table public.access_log enable row level security;

create policy "family reads access log" on public.access_log
  for select to authenticated using (public.is_family(patient_id));
create policy "members add own access log lines" on public.access_log
  for insert to authenticated
  with check (public.is_member(patient_id) and user_id = auth.uid());

revoke all on public.access_log from anon;
revoke update, delete on public.access_log from authenticated;
grant select, insert on public.access_log to authenticated;

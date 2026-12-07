-- Kin: database tables, row-level security (RLS) and private storage
-- Paste this whole file into Supabase > SQL Editor and click Run.
-- Synthetic data only. No NRIC, address, batch numbers or anything Kin does not need.

-- ---------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------

-- The senior being cared for (e.g. synthetic "Ah Ma")
create table public.patients (
  id            uuid primary key default gen_random_uuid(),
  display_name  text not null,               -- a nickname, not a legal name
  created_at    timestamptz not null default now()
);

-- Who is in this senior's care circle, and as what
create table public.care_members (
  patient_id  uuid not null references public.patients(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null check (role in ('family', 'helper')),
  language    text not null default 'en' check (language in ('en', 'id')),
  primary key (patient_id, user_id)
);

-- Each medicine, drafted by AI from a label photo, then confirmed by family
create table public.medicines (
  id                 uuid primary key default gen_random_uuid(),
  patient_id         uuid not null references public.patients(id) on delete cascade,
  name               text not null,          -- e.g. "Metformin"
  strength           text,                   -- e.g. "500 mg"
  form               text,                   -- tablet, capsule, drops...
  instructions_en    text,                   -- as printed on the label
  instructions_id    text,                   -- Indonesian, for the helper
  label_photo_path   text,                   -- path in the label-photos bucket
  status             text not null default 'draft'
                     check (status in ('draft', 'confirmed', 'stopped')),
  confirmed_by       uuid references auth.users(id),
  confirmed_at       timestamptz,
  created_at         timestamptz not null default now()
);

-- When each medicine is due. Only confirmed medicines should get these.
create table public.schedule_items (
  id            uuid primary key default gen_random_uuid(),
  patient_id    uuid not null references public.patients(id) on delete cascade,
  medicine_id   uuid not null references public.medicines(id) on delete cascade,
  time_of_day   time not null,                       -- e.g. 08:00
  days_of_week  smallint[] not null default '{1,2,3,4,5,6,7}',  -- 1 = Monday
  dose_amount   numeric not null default 1,          -- 0.5 for half a tablet
  dose_unit     text not null default 'tablet',
  note_en       text,                                -- "after breakfast"
  note_id       text,                                -- "setelah sarapan"
  created_at    timestamptz not null default now()
);

-- Did she take it? One row per dose per time slot.
create table public.dose_logs (
  id                uuid primary key default gen_random_uuid(),
  patient_id        uuid not null references public.patients(id) on delete cascade,
  schedule_item_id  uuid not null references public.schedule_items(id) on delete cascade,
  scheduled_for     timestamptz not null,
  status            text not null check (status in ('taken', 'missed', 'skipped')),
  photo_path        text,                            -- path in the dose-photos bucket
  logged_by         uuid not null default auth.uid() references auth.users(id),
  logged_at         timestamptz not null default now(),
  unique (schedule_item_id, scheduled_for)
);

-- Helper's voice or text notes, original language beside the translation.
-- The visit summary cites these by id, so every summary line has a source.
create table public.notes (
  id               uuid primary key default gen_random_uuid(),
  patient_id       uuid not null references public.patients(id) on delete cascade,
  author           uuid not null default auth.uid() references auth.users(id),
  kind             text not null default 'voice' check (kind in ('voice', 'text')),
  audio_path       text,                             -- path in the voice-notes bucket
  original_text    text,                             -- transcript, e.g. Indonesian
  original_lang    text not null default 'id',
  translated_text  text,                             -- English for the family
  translated_lang  text not null default 'en',
  created_at       timestamptz not null default now()
);

create index on public.medicines (patient_id);
create index on public.schedule_items (patient_id);
create index on public.dose_logs (patient_id, scheduled_for);
create index on public.notes (patient_id, created_at);

-- ---------------------------------------------------------------
-- 2. Helper functions for the security rules
--    "security definer" lets them read care_members without
--    tripping over care_members' own rules (avoids a loop).
-- ---------------------------------------------------------------

create or replace function public.is_member(p uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.care_members
    where patient_id = p and user_id = auth.uid()
  );
$$;

create or replace function public.is_family(p uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.care_members
    where patient_id = p and user_id = auth.uid() and role = 'family'
  );
$$;

-- Same check for storage paths shaped like "<patient_id>/file.jpg".
-- Returns false instead of erroring if the folder is not a valid id.
create or replace function public.is_member_path(path text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return public.is_member(split_part(path, '/', 1)::uuid);
exception when invalid_text_representation then
  return false;
end;
$$;

-- ---------------------------------------------------------------
-- 3. Row-level security: you only see your own senior's care circle
-- ---------------------------------------------------------------

alter table public.patients       enable row level security;
alter table public.care_members   enable row level security;
alter table public.medicines      enable row level security;
alter table public.schedule_items enable row level security;
alter table public.dose_logs      enable row level security;
alter table public.notes          enable row level security;

-- patients: members can see; family can rename
create policy "members read patient" on public.patients
  for select to authenticated using (public.is_member(id));
create policy "family update patient" on public.patients
  for update to authenticated using (public.is_family(id)) with check (public.is_family(id));

-- care_members: members can see who is in the circle; only family changes it
create policy "members read circle" on public.care_members
  for select to authenticated using (public.is_member(patient_id));
create policy "family manage circle" on public.care_members
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

-- medicines and schedule: everyone in the circle reads; only family adds or edits
create policy "members read medicines" on public.medicines
  for select to authenticated using (public.is_member(patient_id));
create policy "family manage medicines" on public.medicines
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

create policy "members read schedule" on public.schedule_items
  for select to authenticated using (public.is_member(patient_id));
create policy "family manage schedule" on public.schedule_items
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

-- dose logs: everyone in the circle reads; anyone in the circle logs a dose as themselves
create policy "members read doses" on public.dose_logs
  for select to authenticated using (public.is_member(patient_id));
create policy "members log doses" on public.dose_logs
  for insert to authenticated
  with check (public.is_member(patient_id) and logged_by = auth.uid());
create policy "author fixes own dose log" on public.dose_logs
  for update to authenticated
  using (logged_by = auth.uid()) with check (logged_by = auth.uid() and public.is_member(patient_id));

-- notes: everyone in the circle reads; anyone in the circle writes as themselves
create policy "members read notes" on public.notes
  for select to authenticated using (public.is_member(patient_id));
create policy "members write notes" on public.notes
  for insert to authenticated
  with check (public.is_member(patient_id) and author = auth.uid());

-- Logged-out visitors get nothing at all
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- ---------------------------------------------------------------
-- 4. Private storage buckets (no public links)
--    Upload paths must start with the patient id: "<patient_id>/<file>"
-- ---------------------------------------------------------------

insert into storage.buckets (id, name, public) values
  ('label-photos', 'label-photos', false),
  ('dose-photos',  'dose-photos',  false),
  ('voice-notes',  'voice-notes',  false)
on conflict (id) do nothing;

create policy "members read kin files" on storage.objects
  for select to authenticated
  using (bucket_id in ('label-photos', 'dose-photos', 'voice-notes')
         and public.is_member_path(name));

create policy "members upload kin files" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('label-photos', 'dose-photos', 'voice-notes')
              and public.is_member_path(name));

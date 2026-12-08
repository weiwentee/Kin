-- Kin: health profile (allergies, conditions, past operations, care team) and scanned documents.
-- Run once in Supabase > SQL Editor, after 010.
--
-- Privacy design (Kin keeps only what care needs):
--   * Profile lines are short facts the family has checked, e.g. "Allergy: penicillin (rash)".
--     The helper can read them, in Indonesian, because she needs to know allergies and conditions.
--   * Scanned documents are family-only. Kin keeps the checked summary, not the whole document;
--     the photo is kept only if the family ticks "keep a copy", in a private family-only bucket.
--   * Never stored: NRIC or other ID numbers, addresses, phone numbers, MRNs.

-- 1. Documents the family scanned (discharge summary, memo, letter, appointment card…)
create table if not exists public.health_documents (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  doc_type     text not null default 'other'
               check (doc_type in ('discharge', 'memo', 'referral', 'lab', 'appointment', 'prescription', 'other')),
  title        text not null check (char_length(title) between 1 and 120),
  issued_on    date,
  issuer       text,                     -- clinic or hospital, e.g. "Polyclinic"
  summary_en   text,                     -- short, checked by the family
  image_path   text,                     -- only if the family chose to keep a copy (health-docs bucket)
  created_by   uuid default auth.uid() references auth.users(id),
  created_at   timestamptz not null default now()
);

create index if not exists health_documents_patient on public.health_documents (patient_id, issued_on desc);

-- 2. Profile lines
create table if not exists public.profile_items (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  category     text not null check (category in ('allergy', 'condition', 'procedure', 'care_team', 'other')),
  title_en     text not null check (char_length(title_en) between 1 and 120),  -- "Penicillin"
  title_id     text,                                                           -- "Penisilin" for the helper
  detail       text,                                                           -- "Rash" / "Right eye" / "Polyclinic"
  since        text,                                                           -- "2019", "Mar 2024": as written
  status       text not null default 'current' check (status in ('current', 'past')),
  document_id  uuid references public.health_documents(id) on delete set null,  -- where it came from
  created_by   uuid default auth.uid() references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists profile_items_patient on public.profile_items (patient_id, category);

-- 3. Security rules
alter table public.health_documents enable row level security;
alter table public.profile_items    enable row level security;

-- Documents: family only (the helper doesn't need discharge letters)
create policy "family read documents" on public.health_documents
  for select to authenticated using (public.is_family(patient_id));
create policy "family manage documents" on public.health_documents
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

-- Profile lines: everyone in the circle reads (the helper sees allergies); only family edits
create policy "members read profile" on public.profile_items
  for select to authenticated using (public.is_member(patient_id));
create policy "family manage profile" on public.profile_items
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

revoke all on public.health_documents, public.profile_items from anon;
grant select, insert, update, delete on public.health_documents, public.profile_items to authenticated;

-- 4. Private bucket for document photos the family chose to keep: family only, images and PDF, max 8 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('health-docs', 'health-docs', false, 8388608, '{image/jpeg,image/png,image/webp,application/pdf}')
on conflict (id) do nothing;

create policy "family read health docs" on storage.objects
  for select to authenticated
  using (bucket_id = 'health-docs' and public.is_family_path(name));
create policy "family upload health docs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'health-docs' and public.is_family_path(name));
create policy "family delete health docs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'health-docs' and public.is_family_path(name));

-- 5. The access log can record opening a kept document
alter table public.access_log drop constraint if exists access_log_action_check;
alter table public.access_log add constraint access_log_action_check check (action in
  ('view_photo', 'view_label', 'play_voice', 'make_summary', 'delete_old', 'auto_delete', 'view_document'));

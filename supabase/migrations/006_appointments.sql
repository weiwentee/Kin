-- Kin: care visits (physiotherapist, doctor, nurse...) the family adds and the helper sees.
-- Run once in Supabase > SQL Editor, after 005.
-- Same rules as medicines: everyone in the circle reads; only family adds, edits or cancels.

create table if not exists public.appointments (
  id             uuid primary key default gen_random_uuid(),
  patient_id     uuid not null references public.patients(id) on delete cascade,
  original_text  text not null,                 -- what the family typed
  kind_en        text not null,                 -- "Physiotherapist"
  kind_id        text,                          -- "Fisioterapis"
  visit_date     date not null,                 -- 2027-07-25
  visit_time     time,                          -- null if the family didn't give one
  place          text not null default 'home' check (place in ('home', 'clinic', 'other')),
  note_en        text,                          -- "Home visit"
  note_id        text,                          -- "Kunjungan ke rumah"
  status         text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  created_by     uuid not null default auth.uid() references auth.users(id),
  created_at     timestamptz not null default now()
);

create index if not exists appointments_patient_date on public.appointments (patient_id, visit_date);

alter table public.appointments enable row level security;

create policy "members read appointments" on public.appointments
  for select to authenticated using (public.is_member(patient_id));
create policy "family manage appointments" on public.appointments
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

revoke all on public.appointments from anon;
grant select, insert, update, delete on public.appointments to authenticated;

-- Helper's screen updates live when the family adds or cancels a visit
alter publication supabase_realtime add table public.appointments;

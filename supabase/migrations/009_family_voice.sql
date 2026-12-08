-- Kin: grandkid voice messages that play for the senior after a round of medicines.
-- Run once in Supabase > SQL Editor, after 008.
-- Same rules as the rest of Kin: everyone in the care circle can listen;
-- only family can add, switch off or delete a message. Files stay private.

-- 1. The messages
create table if not exists public.family_messages (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  from_label  text not null check (char_length(from_label) between 1 and 60),  -- "Jun Hao (grandson)"
  audio_path  text not null,                     -- path in the family-voice bucket
  mime_type   text not null,
  seconds     smallint check (seconds between 1 and 60),
  active      boolean not null default true,     -- off = kept but not played
  created_by  uuid not null default auth.uid() references auth.users(id),
  created_at  timestamptz not null default now()
);

create index if not exists family_messages_patient on public.family_messages (patient_id, created_at desc);

alter table public.family_messages enable row level security;

create policy "members read family messages" on public.family_messages
  for select to authenticated using (public.is_member(patient_id));
create policy "family manage family messages" on public.family_messages
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

revoke all on public.family_messages from anon;
grant select, insert, update, delete on public.family_messages to authenticated;

-- 2. When a message was played ("Ah Ma heard Jun Hao at 08:07")
create table if not exists public.message_plays (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  message_id  uuid not null references public.family_messages(id) on delete cascade,
  played_by   uuid not null default auth.uid() references auth.users(id),
  played_at   timestamptz not null default now()
);

create index if not exists message_plays_patient on public.message_plays (patient_id, played_at desc);

alter table public.message_plays enable row level security;

create policy "members read plays" on public.message_plays
  for select to authenticated using (public.is_member(patient_id));
create policy "members log own plays" on public.message_plays
  for insert to authenticated with check (public.is_member(patient_id) and played_by = auth.uid());

revoke all on public.message_plays from anon;
revoke update, delete on public.message_plays from authenticated;
grant select, insert on public.message_plays to authenticated;

-- 3. Private bucket for the recordings: audio only, max 5 MB
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('family-voice', 'family-voice', false, 5242880, '{audio/webm,audio/mp4,audio/mpeg,audio/ogg,audio/wav}')
on conflict (id) do nothing;

-- Paths start with the patient id, like the other buckets: "<patient_id>/<date>/<file>"
create or replace function public.is_family_path(path text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  return public.is_family(split_part(path, '/', 1)::uuid);
exception when invalid_text_representation then
  return false;
end;
$$;

create policy "members play family voice" on storage.objects
  for select to authenticated
  using (bucket_id = 'family-voice' and public.is_member_path(name));
create policy "family upload family voice" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'family-voice' and public.is_family_path(name));
create policy "family delete family voice" on storage.objects
  for delete to authenticated
  using (bucket_id = 'family-voice' and public.is_family_path(name));

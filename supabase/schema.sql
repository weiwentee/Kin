-- Kin database setup (run once in the Supabase SQL Editor).
-- Synthetic data only. Row-level security is off for Day 2; see the team plan.

create table medicines (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  strength text,
  instructions text,
  times text[],
  confirmed boolean default false,
  label_photo text,
  created_at timestamptz default now()
);

create table doses (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid references medicines(id),
  due_at timestamptz,
  given_at timestamptz,
  photo text,
  given_by text
);

create table notes (
  id uuid primary key default gen_random_uuid(),
  author text,
  audio text,
  original_text text,
  original_lang text,
  english_text text,
  created_at timestamptz default now()
);

-- Live updates for the family screen
alter publication supabase_realtime add table doses, notes;

-- Storage: create a public bucket named "uploads" in the dashboard first, then:
create policy "demo upload" on storage.objects
  for insert to anon with check (bucket_id = 'uploads');
create policy "demo read" on storage.objects
  for select to anon using (bucket_id = 'uploads');

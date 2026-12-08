-- Kin: remember when a medicine was stopped, so the visit summary can say
-- "Amlodipine 5 mg stopped on 4 Dec". Run once in Supabase > SQL Editor.
-- The app still works before this is run; it just can't show the stop date.
alter table public.medicines add column if not exists stopped_at timestamptz;

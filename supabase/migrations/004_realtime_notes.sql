-- Kin: show new helper notes on the family screen without refreshing.
-- Run once in Supabase > SQL Editor, after 003_realtime.sql.
-- Row-level security still applies: people only receive their own care circle's notes.
alter publication supabase_realtime add table public.notes;

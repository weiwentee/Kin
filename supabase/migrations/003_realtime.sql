-- Kin: let the family view update live when the helper ticks a dose.
-- Run once in Supabase > SQL Editor. Row-level security still applies:
-- people only receive updates for their own senior's care circle.
alter publication supabase_realtime add table public.dose_logs;

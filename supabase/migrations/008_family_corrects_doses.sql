-- Kin: let family correct any dose record in their care circle (e.g. on the helper's rest day,
-- the helper ticked 07:30 as missed but the family actually gave it).
-- The corrected record then shows who changed it ("by family"). Run once after 007.
create policy "family corrects dose logs" on public.dose_logs
  for update to authenticated
  using (public.is_family(patient_id))
  with check (public.is_family(patient_id) and logged_by = auth.uid());

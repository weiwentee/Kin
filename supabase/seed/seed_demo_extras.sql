-- Kin: synthetic demo data for supplies (migration 010) and the health profile (migration 011).
-- SYNTHETIC ONLY. No real person, document, clinic record or ID.
--
-- Run AFTER seed_demo.sql (it uses the same Ah Ma) and after migrations 010 and 011.
-- Run it again before each rehearsal: it resets the stock to the demo's starting numbers
-- (one medicine and the diapers running low, the rest fine). Profile rows are only added once.

do $$
declare
  fam    uuid;
  helper uuid;
  ah_ma  constant uuid := 'a0000000-0000-4000-8000-000000000001';
  disch  constant uuid := 'f1000000-0000-4000-8000-000000000001';
  today  date := (now() at time zone 'Asia/Singapore')::date;
begin
  select id into fam    from auth.users where email = 'family.demo@example.com';
  select id into helper from auth.users where email = 'helper.demo@example.com';
  if fam is null or helper is null or not exists (select 1 from public.patients where id = ah_ma) then
    raise exception 'Run seed_demo.sql first.';
  end if;

  -- ---------------- Supplies ----------------
  -- Medicines are matched to her schedule by name + strength + unit, so ticking a dose counts them down.
  insert into public.supplies
    (id, patient_id, kind, name, name_id, medicine_name, medicine_strength, unit, on_hand, per_day, pack_size, pack_label, low_days, created_by)
  values
    ('f2000000-0000-4000-8000-000000000001', ah_ma, 'medicine', 'Amlodipine 10 mg', null, 'Amlodipine', '10 mg', 'tablet', 5, null, 30, 'box of 30', 7, fam),
    ('f2000000-0000-4000-8000-000000000002', ah_ma, 'medicine', 'Metformin 500 mg', null, 'Metformin', '500 mg', 'tablet', 38, null, 60, 'box of 60', 7, fam),
    ('f2000000-0000-4000-8000-000000000003', ah_ma, 'medicine', 'Atorvastatin 20 mg', null, 'Atorvastatin', '20 mg', 'tablet', 24, null, 30, 'box of 30', 7, fam),
    ('f2000000-0000-4000-8000-000000000004', ah_ma, 'inhaler', 'Salbutamol inhaler (when needed)', 'Inhaler salbutamol (kalau perlu)', null, null, 'puff', 150, 2, 200, 'inhaler of 200 puffs', 14, fam),
    ('f2000000-0000-4000-8000-000000000005', ah_ma, 'diaper', 'Adult diapers (M)', 'Popok dewasa (M)', null, null, 'piece', 12, 5, 10, 'pack of 10', 5, fam),
    ('f2000000-0000-4000-8000-000000000006', ah_ma, 'nutrition', 'Milk powder (adult formula)', 'Susu bubuk (dewasa)', null, null, 'scoop', 70, 6, 60, 'tin of 900 g', 5, fam),
    ('f2000000-0000-4000-8000-000000000007', ah_ma, 'care', 'Wet wipes', 'Tisu basah', null, null, 'piece', 90, 10, 80, 'pack of 80', 5, fam)
  on conflict (id) do update set on_hand = excluded.on_hand, low_reported_at = null, active = true, updated_at = now();

  -- Start the history fresh: a few days of the helper's diaper logs, so Kin learns the real rate (about 5.5 a day)
  delete from public.supply_events where patient_id = ah_ma;
  insert into public.supply_events (patient_id, supply_id, reason, change, created_by, at)
  select ah_ma, 'f2000000-0000-4000-8000-000000000005', 'used', -n, helper, (today - d + time '21:00') at time zone 'Asia/Singapore'
  from (values (4, 5), (3, 6), (2, 5), (1, 6)) as v(d, n);
  -- Those logs came off the stock: put it back to the starting count the demo needs
  update public.supplies set on_hand = 12 where id = 'f2000000-0000-4000-8000-000000000005';

  -- ---------------- Health profile ----------------
  insert into public.health_documents (id, patient_id, doc_type, title, issued_on, issuer, summary_en, created_by)
  values (disch, ah_ma, 'discharge', 'Discharge summary', today - 18, 'General Hospital (demo)',
          'Admitted for 2 days after a fall at home. No fracture found. Discharged home with a physiotherapy referral.', fam)
  on conflict (id) do nothing;

  insert into public.profile_items (id, patient_id, category, title_en, title_id, detail, since, status, document_id, created_by)
  values
    ('f3000000-0000-4000-8000-000000000001', ah_ma, 'allergy',   'Penicillin',          'Penisilin',            'Rash',                    null,         'current', disch, fam),
    ('f3000000-0000-4000-8000-000000000002', ah_ma, 'condition', 'Type 2 diabetes',     'Diabetes tipe 2',      null,                      '2015',       'current', null,  fam),
    ('f3000000-0000-4000-8000-000000000003', ah_ma, 'condition', 'High blood pressure', 'Tekanan darah tinggi', null,                      '2012',       'current', null,  fam),
    ('f3000000-0000-4000-8000-000000000004', ah_ma, 'condition', 'High cholesterol',    'Kolesterol tinggi',    null,                      '2016',       'current', null,  fam),
    ('f3000000-0000-4000-8000-000000000005', ah_ma, 'procedure', 'Hospital stay after a fall', 'Rawat inap setelah jatuh', '2 days, no fracture', to_char(today - 18, 'Mon YYYY'), 'past', disch, fam),
    ('f3000000-0000-4000-8000-000000000006', ah_ma, 'procedure', 'Cataract surgery, right eye', 'Operasi katarak, mata kanan', null, '2023', 'past', null, fam),
    ('f3000000-0000-4000-8000-000000000007', ah_ma, 'care_team', 'Dr Lee (demo)',       null,                   'Polyclinic, regular reviews', null,       'current', null,  fam)
  on conflict (id) do nothing;

  raise notice 'Kin demo supplies and health profile ready.';
end $$;

-- Kin: synthetic demo data (Ah Ma, Siti, one week of doses and notes)
-- SYNTHETIC ONLY. No real person, label, NRIC or record.
--
-- Before running:
--   1. 001_schema.sql has been run.
--   2. Two users exist under Authentication > Users:
--        family.demo@example.com   and   helper.demo@example.com
-- Then paste this whole file into Supabase > SQL Editor and click Run.
--
-- Dates are relative to today (Singapore time), so the demo always shows
-- "this week". Safe to run again: it skips rows that already exist.

do $$
declare
  fam    uuid;
  helper uuid;
  ah_ma  constant uuid := 'a0000000-0000-4000-8000-000000000001';

  -- medicines (fixed ids so other files can refer to them)
  m_metformin  constant uuid := 'b0000000-0000-4000-8000-000000000001';
  m_amlo5      constant uuid := 'b0000000-0000-4000-8000-000000000002';
  m_amlo10     constant uuid := 'b0000000-0000-4000-8000-000000000003';
  m_atorva     constant uuid := 'b0000000-0000-4000-8000-000000000004';
  m_aspirin    constant uuid := 'b0000000-0000-4000-8000-000000000005';
  m_omep       constant uuid := 'b0000000-0000-4000-8000-000000000006';

  today date := (now() at time zone 'Asia/Singapore')::date;
  change_day date := (now() at time zone 'Asia/Singapore')::date - 4;  -- amlodipine 5 mg -> 10 mg
begin
  select id into fam    from auth.users where email = 'family.demo@example.com';
  select id into helper from auth.users where email = 'helper.demo@example.com';
  if fam is null or helper is null then
    raise exception 'Create family.demo@example.com and helper.demo@example.com under Authentication > Users first.';
  end if;

  -- ---------------- Patient and care circle ----------------
  insert into public.patients (id, display_name)
  values (ah_ma, 'Ah Ma')
  on conflict (id) do nothing;

  insert into public.care_members (patient_id, user_id, role, language) values
    (ah_ma, fam,    'family', 'en'),
    (ah_ma, helper, 'helper', 'id')
  on conflict do nothing;

  -- ---------------- Medicines (from mock labels L01-L06) ----------------
  insert into public.medicines
    (id, patient_id, name, strength, form, instructions_en, instructions_id,
     status, confirmed_by, confirmed_at, created_at)
  values
    (m_metformin, ah_ma, 'Metformin', '500 mg', 'tablet',
     'Take 1 tablet twice a day, after breakfast and after dinner.',
     'Minum 1 tablet dua kali sehari, setelah sarapan dan setelah makan malam.',
     'confirmed', fam, now() - interval '30 days', now() - interval '30 days'),

    (m_amlo5, ah_ma, 'Amlodipine', '5 mg', 'tablet',
     'Take 1 tablet once a day in the morning.',
     'Minum 1 tablet sekali sehari pada pagi hari.',
     'stopped', fam, now() - interval '30 days', now() - interval '30 days'),

    (m_amlo10, ah_ma, 'Amlodipine', '10 mg', 'tablet',
     'Take 1 tablet once a day in the morning.',
     'Minum 1 tablet sekali sehari pada pagi hari.',
     'confirmed', fam, change_day - interval '1 day', change_day - interval '1 day'),

    (m_atorva, ah_ma, 'Atorvastatin', '20 mg', 'tablet',
     'Take 1 tablet once a day at night.',
     'Minum 1 tablet sekali sehari pada malam hari.',
     'confirmed', fam, now() - interval '30 days', now() - interval '30 days'),

    (m_aspirin, ah_ma, 'Aspirin (enteric-coated)', '100 mg', 'tablet',
     'Take 1 tablet once a day after breakfast. Swallow whole, do not chew/crush.',
     'Minum 1 tablet sekali sehari setelah sarapan. Telan utuh, jangan dikunyah atau dihancurkan.',
     'confirmed', fam, now() - interval '30 days', now() - interval '30 days'),

    (m_omep, ah_ma, 'Omeprazole', '20 mg', 'capsule',
     'Take 1 capsule once a day, 30 minutes before breakfast.',
     'Minum 1 kapsul sekali sehari, 30 menit sebelum sarapan.',
     'confirmed', fam, now() - interval '30 days', now() - interval '30 days')
  on conflict (id) do nothing;

  -- ---------------- Schedule ----------------
  insert into public.schedule_items
    (id, patient_id, medicine_id, time_of_day, dose_amount, dose_unit, note_en, note_id)
  values
    ('c0000000-0000-4000-8000-000000000001', ah_ma, m_omep,      '07:30', 1, 'capsule', '30 min before breakfast', '30 menit sebelum sarapan'),
    ('c0000000-0000-4000-8000-000000000002', ah_ma, m_amlo5,     '08:00', 1, 'tablet',  'in the morning',          'pagi hari'),
    ('c0000000-0000-4000-8000-000000000003', ah_ma, m_amlo10,    '08:00', 1, 'tablet',  'in the morning',          'pagi hari'),
    ('c0000000-0000-4000-8000-000000000004', ah_ma, m_metformin, '08:30', 1, 'tablet',  'after breakfast',         'setelah sarapan'),
    ('c0000000-0000-4000-8000-000000000005', ah_ma, m_aspirin,   '08:30', 1, 'tablet',  'after breakfast, swallow whole', 'setelah sarapan, telan utuh'),
    ('c0000000-0000-4000-8000-000000000006', ah_ma, m_metformin, '19:30', 1, 'tablet',  'after dinner',            'setelah makan malam'),
    ('c0000000-0000-4000-8000-000000000007', ah_ma, m_atorva,    '21:30', 1, 'tablet',  'at night',                'malam hari')
  on conflict (id) do nothing;

  -- ---------------- Dose log: last 6 days + today so far ----------------
  -- Every slot is "taken", except two misses that the demo talks about.
  insert into public.dose_logs
    (patient_id, schedule_item_id, scheduled_for, status, logged_by, logged_at)
  select
    ah_ma,
    s.id,
    slot,
    case
      when s.medicine_id = m_atorva    and d = today - 3 then 'missed'   -- fell asleep early
      when s.medicine_id = m_metformin and s.time_of_day = '19:30' and d = today - 5 then 'missed'
      else 'taken'
    end,
    helper,
    slot + interval '6 minutes'
  from public.schedule_items s
  cross join generate_series(today - 6, today, interval '1 day') as g(day)
  cross join lateral (select g.day::date as d) dd
  cross join lateral (select (d + s.time_of_day) at time zone 'Asia/Singapore' as slot) ss
  where s.patient_id = ah_ma
    and slot < now()                                          -- nothing in the future
    and (s.medicine_id <> m_amlo5  or d <  change_day)        -- 5 mg until the change
    and (s.medicine_id <> m_amlo10 or d >= change_day)        -- 10 mg from the change
  on conflict (schedule_item_id, scheduled_for) do nothing;

  -- ---------------- Helper's notes (Indonesian + English) ----------------
  -- Observations only. Kin never turns these into a diagnosis.
  insert into public.notes
    (id, patient_id, author, kind, original_text, original_lang, translated_text, translated_lang, created_at)
  values
    ('d0000000-0000-4000-8000-000000000001', ah_ma, helper, 'voice',
     'Nenek makan siang dengan baik dan jalan-jalan sebentar di bawah blok.', 'id',
     'Grandma ate lunch well and took a short walk downstairs.', 'en',
     ((today - 6) + time '13:10') at time zone 'Asia/Singapore'),

    ('d0000000-0000-4000-8000-000000000002', ah_ma, helper, 'voice',
     'Nenek bilang tidurnya kurang nyenyak tadi malam.', 'id',
     'Grandma said she did not sleep well last night.', 'en',
     ((today - 5) + time '09:00') at time zone 'Asia/Singapore'),

    ('d0000000-0000-4000-8000-000000000003', ah_ma, helper, 'voice',
     'Tadi malam Nenek sudah tidur sebelum saya kasih obat malam, jadi obatnya belum diminum.', 'id',
     'Last night Grandma fell asleep before I gave her the night medicine, so it was not taken.', 'en',
     ((today - 2) + time '07:45') at time zone 'Asia/Singapore'),

    ('d0000000-0000-4000-8000-000000000004', ah_ma, helper, 'voice',
     'Pergelangan kaki Nenek kelihatan agak bengkak sejak dua hari ini.', 'id',
     'Grandma''s ankles have looked a bit swollen for the past two days.', 'en',
     ((today - 2) + time '18:20') at time zone 'Asia/Singapore'),

    ('d0000000-0000-4000-8000-000000000005', ah_ma, helper, 'voice',
     'Nenek bilang agak pusing waktu bangun dari kursi pagi ini.', 'id',
     'Grandma said she felt a bit dizzy when getting up from her chair this morning.', 'en',
     ((today - 1) + time '10:15') at time zone 'Asia/Singapore'),

    ('d0000000-0000-4000-8000-000000000006', ah_ma, helper, 'voice',
     'Nenek minta tanyakan ke dokter apakah boleh minum teh herbal.', 'id',
     'Grandma asked us to check with the doctor whether she can drink herbal tea.', 'en',
     least(now(), (today + time '09:30') at time zone 'Asia/Singapore'))
  on conflict (id) do nothing;

  raise notice 'Kin demo data ready for Ah Ma.';
end $$;

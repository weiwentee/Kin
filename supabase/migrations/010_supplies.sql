-- Kin: supplies (medicines, inhaler puffs, diapers, milk powder, anything that runs out).
-- Run once in Supabase > SQL Editor, after 009.
--
-- How the numbers stay right:
--   * Every change is a line in supply_events (restock, used, count, low, dose). Lines are never edited.
--   * A trigger applies each line to supplies.on_hand, so the helper can log usage
--     without being allowed to edit the supply itself.
--   * When a dose is ticked "taken", a second trigger takes it off the matching medicine's stock.
--     Matching is by medicine name + strength + unit, so it keeps working after the family changes
--     a medicine's times (which saves a new medicine version). Un-ticking puts it back.
-- Same rules as the rest of Kin: everyone in the circle reads; only family adds or edits supplies.

-- 1. What the family keeps at home
create table if not exists public.supplies (
  id                 uuid primary key default gen_random_uuid(),
  patient_id         uuid not null references public.patients(id) on delete cascade,
  kind               text not null check (kind in ('medicine', 'inhaler', 'diaper', 'nutrition', 'care', 'other')),
  name               text not null check (char_length(name) between 1 and 80),   -- "Adult diapers (M)"
  name_id            text,                                -- what the helper sees: "Popok dewasa (M)"
  medicine_name      text,                                -- set for medicines and inhalers on the schedule
  medicine_strength  text,
  unit               text not null default 'piece',       -- tablet, capsule, puff, piece, scoop, g, ml, sachet...
  on_hand            numeric not null default 0 check (on_hand >= 0),
  per_day            numeric check (per_day is null or per_day >= 0),  -- family's estimate when not on the schedule
  pack_size          numeric check (pack_size is null or pack_size > 0), -- one pack holds this many units
  pack_label         text,                                -- "box of 30", "tin of 900 g"
  low_days           smallint not null default 7 check (low_days between 1 and 60), -- warn this many days before it runs out
  active             boolean not null default true,
  low_reported_at    timestamptz,                         -- the helper tapped "running low"
  note               text,
  created_by         uuid default auth.uid() references auth.users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index if not exists supplies_patient on public.supplies (patient_id, active);

-- 2. Every change to a supply
create table if not exists public.supply_events (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  supply_id    uuid not null references public.supplies(id) on delete cascade,
  reason       text not null check (reason in ('restock', 'used', 'count', 'low', 'dose')),
  change       numeric not null default 0,      -- +30 restock, -1 used; for 'count' the trigger works it out
  count_to     numeric check (count_to is null or count_to >= 0),  -- 'count' only: what is actually there
  dose_log_id  uuid references public.dose_logs(id) on delete set null,
  note         text,
  created_by   uuid default auth.uid() references auth.users(id),
  at           timestamptz not null default now()
);

create index if not exists supply_events_supply on public.supply_events (supply_id, at desc);
create index if not exists supply_events_patient on public.supply_events (patient_id, at desc);

-- 3. Apply each line to the stock (runs as the table owner, so helpers never edit supplies directly)
create or replace function public.apply_supply_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  current_amount numeric;
begin
  select on_hand into current_amount from public.supplies
  where id = new.supply_id and patient_id = new.patient_id
  for update;
  if not found then
    raise exception 'Supply not found in this care circle';
  end if;

  if new.reason = 'count' then
    if new.count_to is null then raise exception 'A count needs count_to'; end if;
    new.change := new.count_to - current_amount;
  elsif new.reason = 'low' then
    new.change := 0;
  elsif new.reason = 'restock' and new.change <= 0 then
    raise exception 'A restock must add something';
  elsif new.reason = 'used' and new.change >= 0 then
    raise exception 'Used must take something away';
  end if;

  -- Stock can't go below zero, so record what actually came off ("used 100" with 39 left = -39)
  if new.change < 0 then
    new.change := greatest(new.change, -current_amount);
  end if;

  update public.supplies set
    on_hand = greatest(0, current_amount + new.change),
    low_reported_at = case
      when new.reason = 'low' then now()
      when new.reason = 'restock' then null
      else low_reported_at
    end,
    updated_at = now()
  where id = new.supply_id;
  return new;
end;
$$;

drop trigger if exists supply_events_apply on public.supply_events;
create trigger supply_events_apply
  before insert on public.supply_events
  for each row execute function public.apply_supply_event();

-- 4. A dose ticked "taken" comes off the matching medicine's stock; un-ticking puts it back.
create or replace function public.supply_on_dose()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  item     record;
  delta    numeric := 0;
  supply   uuid;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  select s.dose_amount, s.dose_unit, m.name, m.strength into item
  from public.schedule_items s
  join public.medicines m on m.id = s.medicine_id
  where s.id = new.schedule_item_id;
  if not found then return new; end if;

  if new.status = 'taken' then
    delta := -item.dose_amount;
  elsif tg_op = 'UPDATE' and old.status = 'taken' then
    delta := item.dose_amount;            -- "Wrong? Mark as not taken": give it back
  end if;
  if delta = 0 then return new; end if;

  select id into supply from public.supplies
  where patient_id = new.patient_id
    and active
    and medicine_name is not null
    and lower(trim(medicine_name)) = lower(trim(item.name))
    and lower(replace(coalesce(medicine_strength, ''), ' ', '')) = lower(replace(coalesce(item.strength, ''), ' ', ''))
    and unit = item.dose_unit
  order by created_at
  limit 1;
  if supply is null then return new; end if;   -- not tracked: nothing to do

  insert into public.supply_events (patient_id, supply_id, reason, change, dose_log_id, created_by)
  values (new.patient_id, supply, 'dose', delta, new.id, coalesce(auth.uid(), new.logged_by));
  return new;
end;
$$;

drop trigger if exists dose_logs_supply on public.dose_logs;
create trigger dose_logs_supply
  after insert or update of status on public.dose_logs
  for each row execute function public.supply_on_dose();

-- 5. Security rules
alter table public.supplies      enable row level security;
alter table public.supply_events enable row level security;

create policy "members read supplies" on public.supplies
  for select to authenticated using (public.is_member(patient_id));
create policy "family manage supplies" on public.supplies
  for all to authenticated using (public.is_family(patient_id)) with check (public.is_family(patient_id));

create policy "members read supply events" on public.supply_events
  for select to authenticated using (public.is_member(patient_id));
-- Anyone in the circle can log usage, a count, a restock or "running low" as themselves.
-- 'dose' lines only come from the dose trigger above.
create policy "members log supply events" on public.supply_events
  for insert to authenticated
  with check (
    public.is_member(patient_id)
    and created_by = auth.uid()
    and reason <> 'dose'
    and exists (select 1 from public.supplies s where s.id = supply_id and s.patient_id = supply_events.patient_id)
  );

revoke all on public.supplies, public.supply_events from anon;
grant select, insert, update, delete on public.supplies to authenticated;
revoke update, delete on public.supply_events from authenticated;
grant select, insert on public.supply_events to authenticated;

-- Family and helper screens update live when stock changes
alter publication supabase_realtime add table public.supplies;

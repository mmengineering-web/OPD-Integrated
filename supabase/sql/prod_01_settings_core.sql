-- OPD production (one project per site), part 1: roles, settings, audit, workflow guard. Part 2 (prod_02_fleet_core.sql) holds the fleet model.
-- Run in order: op_profile.sql, prod_01, prod_02, prod_03, prod_04. Safe to run twice. op_profile.sql gives the roles: viewer, data_entry, site_admin, super_admin.
-- Contains no data and no keys. Settings tables start empty; prod_04 adds the starter codes, lists and settings.
-- Units: ore and stock in tonnes (wet basis), overburden in BCM. Dry tonnes = wet x (1 - moisture/100).

-- ---------------------------------------------------------------- helpers
create or replace function public.pd_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.op_profile where user_id = auth.uid() and is_active;
$$;
create or replace function public.pd_is_admin() returns boolean
language sql stable as $$ select coalesce(public.pd_role() in ('site_admin','super_admin'), false); $$;
create or replace function public.pd_can_enter() returns boolean
language sql stable as $$ select coalesce(public.pd_role() in ('data_entry','site_admin','super_admin'), false); $$;
create or replace function public.pd_can_read() returns boolean
language sql stable as $$ select public.pd_role() is not null; $$;

create or replace function public.pd_touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

-- ---------------------------------------------------------------- settings (admin writes, everyone signed in reads)
-- Generic lists: contractor, shift, pit, block, material, stockpile, truck_type, delay_category,
-- breakdown_reason, repair_status, risk_level, hazard_category, construction_category, mapping_status.
create table if not exists public.pd_list_item (
  list_key   text not null,
  code       text not null,
  label      text not null,
  parent_code text,                       -- for example a block under a pit
  sort_order int  not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (list_key, code)
);

create table if not exists public.pd_foreman (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  contractor_code text not null,
  user_id       uuid references auth.users(id),   -- optional link to the login
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Tonnes (or BCM) per trip, wet basis. A new factor is a new row with a later valid_from.
create table if not exists public.pd_truck_factor (
  truck_type  text not null,
  material_code text not null,
  factor      numeric not null check (factor > 0),
  valid_from  date not null default current_date,
  updated_at  timestamptz not null default now(),
  primary key (truck_type, material_code, valid_from)
);

create table if not exists public.pd_setting (
  key text primary key, value text not null, updated_at timestamptz not null default now()
);  -- keys: calendar_year, first_day_of_week (0 = Sunday ... 6 = Saturday)

create table if not exists public.pd_spo (
  contractor_code text primary key,
  shifts_per_day  numeric not null check (shifts_per_day >= 0),
  hours_per_shift numeric not null check (hours_per_shift between 0 and 24),
  breakdown_hours numeric not null default 0 check (breakdown_hours >= 0),
  slippery_factor numeric not null default 0 check (slippery_factor >= 0),
  updated_at timestamptz not null default now()
);
-- Minutes per shift for each delay category (daily meeting, rest and meal, shift change, ...).
create table if not exists public.pd_spo_delay (
  contractor_code text not null references public.pd_spo(contractor_code) on delete cascade,
  delay_code      text not null,
  minutes         numeric not null default 0 check (minutes >= 0),
  updated_at      timestamptz not null default now(),
  primary key (contractor_code, delay_code)
);

create table if not exists public.pd_calendar (
  contractor_code text not null,
  work_date  date not null,
  day_off    boolean not null default false,
  rain_hour  numeric not null default 0 check (rain_hour between 0 and 24),
  survey_gc_hour numeric not null default 0 check (survey_gc_hour >= 0),
  break_fasting_hour numeric not null default 0 check (break_fasting_hour >= 0),
  others_hour numeric not null default 0 check (others_hour >= 0),
  updated_at timestamptz not null default now(),
  primary key (contractor_code, work_date)
);

-- Plan per contractor, date, kind. pit_code is empty when the plan is not split by pit.
create table if not exists public.pd_plan (
  contractor_code text not null,
  work_date  date not null,
  kind       text not null check (kind in ('soil','ob','quarry','lgo','mgo','hgo','shipment')),
  pit_code   text not null default '',
  plan_value numeric not null check (plan_value >= 0),   -- BCM for ob, tonnes for the rest
  updated_at timestamptz not null default now(),
  primary key (contractor_code, work_date, kind, pit_code)
);

-- Settings audit: who changed what (settings affect every report from the change date on).
create table if not exists public.pd_audit (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id     text,
  action     text not null,
  old_row    jsonb,
  new_row    jsonb,
  reason     text,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);

create or replace function public.pd_audit_trg() returns trigger language plpgsql security definer set search_path = public as $$
declare rid text;
begin
  rid := coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', '');
  insert into public.pd_audit(table_name,row_id,action,old_row,new_row,reason)
  values (tg_table_name, rid, tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end,
          case when tg_op = 'UPDATE' then (to_jsonb(new)->>'edit_reason') end);
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------------------------------------------------------------- shared entry-row guard (workflow)
-- Status: draft -> submitted -> checked -> approved. A reviewer can send a row back: returned.
-- The foreman edits draft and returned rows only. After submit, a change needs a reason.
-- There is no hard delete: is_deleted = true.
create or replace function public.pd_entry_guard() returns trigger language plpgsql as $$
declare r text := public.pd_role();
begin
  if tg_op = 'INSERT' then
    if new.work_date > current_date then raise exception 'Future date is not allowed.'; end if;
    new.submitted_by := auth.uid();
    new.status := coalesce(nullif(new.status,''),'draft');
    if new.status not in ('draft','submitted') then raise exception 'A new entry starts as draft or submitted.'; end if;
    return new;
  end if;
  -- update
  if r = 'data_entry' then
    if old.status not in ('draft','returned') then raise exception 'This entry is already submitted. Ask your supervisor to return it.'; end if;
    if new.status not in ('draft','submitted') then raise exception 'A foreman can only save as draft or submit.'; end if;
    if old.submitted_by is distinct from auth.uid() then raise exception 'You can edit only your own entries.'; end if;
  end if;
  if new.work_date > current_date then raise exception 'Future date is not allowed.'; end if;
  if old.status <> 'draft' and (coalesce(new.edit_reason,'') = '' or new.edit_reason = old.edit_reason)
     and (to_jsonb(new) - 'status' - 'updated_at' - 'edit_reason' - 'is_deleted') is distinct from (to_jsonb(old) - 'status' - 'updated_at' - 'edit_reason' - 'is_deleted') then
    raise exception 'A change after submit needs a reason.';
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------- triggers
do $$
declare t text;
begin
  foreach t in array array['pd_list_item','pd_foreman','pd_truck_factor','pd_setting','pd_spo','pd_spo_delay','pd_calendar','pd_plan'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.pd_audit_trg()', t, t);
  end loop;
end $$;
-- ---------------------------------------------------------------- row level security
do $$
declare t text;
begin
  foreach t in array array['pd_list_item','pd_foreman','pd_truck_factor','pd_setting','pd_spo','pd_spo_delay','pd_calendar','pd_plan'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select to authenticated using (public.pd_can_read())', t, t);
    execute format('drop policy if exists %I_admin on public.%I', t, t);
    execute format('create policy %I_admin on public.%I for all to authenticated using (public.pd_is_admin()) with check (public.pd_is_admin())', t, t);
  end loop;
end $$;
alter table public.pd_audit enable row level security;
drop policy if exists pd_audit_read on public.pd_audit;
create policy pd_audit_read on public.pd_audit for select to authenticated using (public.pd_is_admin());

-- ---------------------------------------------------------------- calendar view (replaces the Excel tblCALENDAR formulas)
-- Delay codes in pd_spo_delay (minutes per shift): daily_meeting, safety_talk, rest_meal, refuel_p2h, relocation,
-- prepare_point, shift_change, tower_lamp, friday_pray (minutes, applies on Fridays only; the Excel stored 1 hour).
-- survey_gc, break_fasting and others are NOT taken from SPO here: the admin types them per date in pd_calendar
-- (SPO values for those three are only the daily caps in the Excel).
-- Faithful to the Excel: EWH plan subtracts rain, slippery, the SPO delays, Friday prayer, survey and GC and break
-- fasting, but NOT "others" (the Excel sums RAIN HOUR to BREAK FASTING for EWH, and RAIN HOUR to OTHERS for TOTAL DELAY).
-- Confirm with the workbook owner whether leaving out "others" is intended.
create or replace view public.pd_calendar_v with (security_invoker = true) as
select c.contractor_code, c.work_date, c.day_off,
       case when c.day_off then 0 else s.shifts_per_day end  as shifts_per_day,
       case when c.day_off then 0 else s.hours_per_shift end as hours_per_shift,
       case when c.day_off then 0 else s.shifts_per_day * s.hours_per_shift end as mohh,
       case when c.day_off then 0 else s.breakdown_hours end as breakdown_hours,
       c.rain_hour, c.survey_gc_hour, c.break_fasting_hour, c.others_hour,
       case when c.day_off then 0 else c.rain_hour * s.slippery_factor end as slippery_hour,
       case when c.day_off then 0 else coalesce(d.delay_hours,0) * s.shifts_per_day end as spo_delay_hour,
       case when c.day_off or extract(dow from c.work_date) <> 5 then 0 else coalesce(f.minutes,0) / 60.0 end as friday_pray_hour,
       case when c.day_off then 0 else
            s.shifts_per_day * s.hours_per_shift - s.breakdown_hours
            - c.rain_hour - c.rain_hour * s.slippery_factor
            - coalesce(d.delay_hours,0) * s.shifts_per_day
            - case when extract(dow from c.work_date) = 5 then coalesce(f.minutes,0) / 60.0 else 0 end
            - c.survey_gc_hour - c.break_fasting_hour end as ewh_plan,
       case when c.day_off then 0 else
            c.rain_hour + c.rain_hour * s.slippery_factor
            + coalesce(d.delay_hours,0) * s.shifts_per_day
            + case when extract(dow from c.work_date) = 5 then coalesce(f.minutes,0) / 60.0 else 0 end
            + c.survey_gc_hour + c.break_fasting_hour + c.others_hour end as total_delay_plan
from public.pd_calendar c
left join public.pd_spo s on s.contractor_code = c.contractor_code
left join lateral (select sum(minutes) / 60.0 as delay_hours from public.pd_spo_delay x
                    where x.contractor_code = c.contractor_code
                      and x.delay_code not in ('survey_gc','break_fasting','others','friday_pray')) d on true
left join public.pd_spo_delay f on f.contractor_code = c.contractor_code and f.delay_code = 'friday_pray';

grant select on public.pd_calendar_v to authenticated;

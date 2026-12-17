-- OPD production, part 2: fleet model. Run after prod_01_settings_core.sql. No data, no keys.
--
-- One idea: the unit shift is the anchor. Every unit (truck, excavator, dozer, grader, light vehicle, lab machine)
-- has one row per shift with an hour meter, and a time log of what it did, where. Everything else is calculated:
--   hours by category      -> PA, MA, UA, EU (CAN formulas), effective working hours, the 14 delay categories
--   trips (truck + loader)  -> production by pit, material and class, week/month/year to date
--   trips by location       -> stockpile in and out, book balance
--   fuel issues             -> litres per engine hour, tank balance
-- Units: ore in tonnes (wet), overburden in BCM, time in hours.

create extension if not exists btree_gist;

-- ---------------------------------------------------------------- master data (admin writes)
create table if not exists public.pd_asset (
  asset_code   text primary key,                    -- DT-01, EXC-02, DOZ-01, OVEN-1 ...
  asset_group  text not null,                       -- EXC, DT, DOZER, BREAKER, GRADER, COMPAC, FT, WT, LV, LT, ADT, LAB ...
  truck_type   text,                                -- for trucks: key into pd_truck_factor
  contractor_code text,
  has_hour_meter boolean not null default true,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Locations form a tree: pit > block > bench; stockpile, waste dump, workshop, fuel station, jetty, lab, road, parking.
create table if not exists public.pd_location (
  location_code text primary key,
  name          text not null,
  kind          text not null check (kind in ('pit','block','bench','stockpile','waste_dump','road','workshop','fuel_station','parking','jetty','lab','other')),
  parent_code   text references public.pd_location(location_code),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- What a unit can be doing. The category drives every availability figure.
--   E effective (productive)   D delay or standby (available but not producing)   B breakdown (down)   X not scheduled
create table if not exists public.pd_activity_code (
  code          text primary key,                   -- LOAD, HAUL, DUMP, SPREAD, RAIN, SLIPPERY, P5M, MEAL, REFUEL, BD-UNSCH ...
  label         text not null,
  category      text not null check (category in ('E','D','B','X')),
  delay_code    text,                               -- D only: rain, slippery, daily_meeting, safety_talk, friday_pray, rest_meal,
                                                    --   refuel_p2h, relocation, prepare_point, shift_change, survey_gc, tower_lamp,
                                                    --   break_fasting, others (the 14 working-hour delay categories)
  breakdown_kind text check (breakdown_kind in ('scheduled','unscheduled','accident')),
  engine_on     boolean not null default false,     -- counts toward engine hours (checked against the hour meter)
  produces      text not null default 'none' check (produces in ('load','haul','dump','spread','dig','support','construction','none')),
  needs_location boolean not null default false,
  is_active     boolean not null default true,
  updated_at    timestamptz not null default now(),
  constraint pd_activity_cat_ok check (
    (category = 'D' and delay_code is not null) or (category <> 'D' and delay_code is null)),
  constraint pd_activity_bd_ok check (
    (category = 'B' and breakdown_kind is not null) or (category <> 'B' and breakdown_kind is null))
);

create table if not exists public.pd_operator (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  contractor_code text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pd_fuel_tank (
  tank_code text primary key,
  location_code text references public.pd_location(location_code),
  capacity_l numeric check (capacity_l > 0),
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- Opening stockpile balance, set once by the admin per stockpile and class (tonnes, wet).
create table if not exists public.pd_stockpile_open (
  stockpile_code text not null references public.pd_location(location_code),
  grade_class    text not null check (grade_class in ('LGO','MGO','HGO','LGOB')),
  as_of_date     date not null,
  tonnes         numeric not null check (tonnes >= 0),
  updated_at     timestamptz not null default now(),
  primary key (stockpile_code, grade_class)
);

-- ---------------------------------------------------------------- event tables (foreman enters)
-- A. unit shift: one row per unit per shift, with hour meter.
create table if not exists public.ev_unit_shift (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid unique,
  work_date     date not null,                      -- date the shift starts
  shift_code    text not null,
  contractor_code text not null,
  foreman_id    uuid not null references public.pd_foreman(id),
  asset_code    text not null references public.pd_asset(asset_code),
  operator_id   uuid references public.pd_operator(id),
  shift_start   timestamptz not null,
  shift_end     timestamptz not null,
  hm_start      numeric check (hm_start >= 0),
  hm_end        numeric,
  remark        text,
  status        text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason   text,
  submitted_by  uuid,
  device_time   timestamptz,
  is_deleted    boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ev_unit_shift_time check (shift_end > shift_start and shift_end - shift_start <= interval '24 hours'),
  constraint ev_unit_shift_hm check (hm_end is null or (hm_start is not null and hm_end >= hm_start))
);
create unique index if not exists ev_unit_shift_dup on public.ev_unit_shift (work_date, shift_code, asset_code) where not is_deleted;

-- B. activity segments: what the unit did, when, where. Segments of one unit shift never overlap.
create table if not exists public.ev_activity (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid unique,
  unit_shift_id uuid not null references public.ev_unit_shift(id),
  start_at      timestamptz not null,
  end_at        timestamptz not null,
  activity_code text not null references public.pd_activity_code(code),
  location_code text references public.pd_location(location_code),
  work_item     text,                               -- construction work item, when the activity is construction
  breakdown_note text,                              -- B only: what failed (free text; a coded reason list can follow)
  remark        text,
  is_deleted    boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ev_activity_time check (end_at > start_at),
  constraint ev_activity_no_overlap exclude using gist (unit_shift_id with =, tstzrange(start_at, end_at) with &&) where (not is_deleted)
);
create index if not exists ev_activity_unit_shift on public.ev_activity(unit_shift_id);

-- C. trips: truck, loader, from where, to where, what, how many. Production is calculated from this.
create table if not exists public.ev_trip (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid unique,
  work_date     date not null,
  shift_code    text not null,
  contractor_code text not null,
  foreman_id    uuid not null references public.pd_foreman(id),
  truck_shift_id  uuid not null references public.ev_unit_shift(id),
  loader_shift_id uuid references public.ev_unit_shift(id),
  source_location text not null references public.pd_location(location_code),
  dest_location   text not null references public.pd_location(location_code),
  material_code text not null,                      -- overburden, limonite, saprolite, waste (list 'material')
  grade_class   text check (grade_class in ('LGO','MGO','HGO','LGOB')),
  trips         int not null check (trips > 0),
  first_at      timestamptz,
  last_at       timestamptz,
  factor_used   numeric,                            -- copied from pd_truck_factor at save: later factor changes never rewrite history
  qty           numeric generated always as (round(trips * factor_used, 3)) stored,   -- BCM for overburden, wet tonnes otherwise
  moisture_pct  numeric check (moisture_pct >= 0 and moisture_pct < 100),
  remark        text,
  status        text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason   text,
  submitted_by  uuid,
  device_time   timestamptz,
  is_deleted    boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ev_trip_time check (first_at is null or last_at is null or last_at >= first_at),
  constraint ev_trip_class check (material_code not in ('limonite','saprolite') or grade_class is not null)
);
create index if not exists ev_trip_day on public.ev_trip(work_date, contractor_code);

-- D. fuel
create table if not exists public.ev_fuel_issue (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null, shift_code text not null, contractor_code text not null,
  foreman_id uuid references public.pd_foreman(id),
  asset_code text not null references public.pd_asset(asset_code),
  tank_code text not null references public.pd_fuel_tank(tank_code),
  issued_at timestamptz not null,
  litres numeric not null check (litres > 0),
  hm_at_issue numeric check (hm_at_issue >= 0),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.ev_fuel_receipt (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null,
  tank_code text not null references public.pd_fuel_tank(tank_code),
  received_at timestamptz not null,
  litres numeric not null check (litres > 0),
  delivery_note text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.ev_fuel_dip (            -- physical tank measurement
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null,
  tank_code text not null references public.pd_fuel_tank(tank_code),
  dip_at timestamptz not null,
  litres numeric not null check (litres >= 0),
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

-- E. stockpile survey (the only stockpile figure typed by hand)
create table if not exists public.ev_stock_survey (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null,
  stockpile_code text not null references public.pd_location(location_code),
  grade_class text not null check (grade_class in ('LGO','MGO','HGO','LGOB')),
  survey_t numeric not null check (survey_t >= 0),
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists ev_stock_survey_dup on public.ev_stock_survey (work_date, stockpile_code, grade_class) where not is_deleted;

-- ---------------------------------------------------------------- guards
-- Unit shift: a submitted shift of a unit with an hour meter needs both readings.
create or replace function public.pd_unit_shift_guard() returns trigger language plpgsql as $$
declare hm boolean;
begin
  select has_hour_meter into hm from public.pd_asset where asset_code = new.asset_code;
  if new.status <> 'draft' and coalesce(hm, true) and (new.hm_start is null or new.hm_end is null) then
    raise exception 'Hour meter start and end are required before you submit.';
  end if;
  return new;
end $$;

-- Activity: inside the shift window, parent still editable by this foreman, location when the code asks for it.
create or replace function public.pd_activity_guard() returns trigger language plpgsql as $$
declare p record; r text := public.pd_role(); c record;
begin
  select * into p from public.ev_unit_shift where id = new.unit_shift_id;
  if not found then raise exception 'Unit shift not found.'; end if;
  if new.start_at < p.shift_start or new.end_at > p.shift_end then
    raise exception 'The activity must be inside the shift time.';
  end if;
  if r = 'data_entry' and (p.status not in ('draft','returned') or p.submitted_by is distinct from auth.uid()) then
    raise exception 'This unit shift is already submitted, or it is not yours.';
  end if;
  select * into c from public.pd_activity_code where code = new.activity_code;
  if c.needs_location and new.location_code is null then
    raise exception 'Location is required for %.', c.label;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- Trip: truck factor on the trip date, copied once. An edit keeps the saved factor unless the truck or material
-- changes; only a site admin may move an old trip to another factor (the app's Recalculate). Loader and truck
-- must belong to the same date and shift.
create or replace function public.pd_trip_guard() returns trigger language plpgsql as $$
declare tt text; ts record; keep_factor boolean := false;
begin
  select * into ts from public.ev_unit_shift where id = new.truck_shift_id;
  if ts.work_date <> new.work_date or ts.shift_code <> new.shift_code then
    raise exception 'The truck shift does not match the trip date and shift.';
  end if;
  if tg_op = 'UPDATE' and new.truck_shift_id = old.truck_shift_id and new.material_code = old.material_code then
    if not public.pd_is_admin() or new.factor_used is null then new.factor_used := old.factor_used; end if;
    keep_factor := true;
  end if;
  select truck_type into tt from public.pd_asset where asset_code = ts.asset_code;
  if not keep_factor then
    select f.factor into new.factor_used from public.pd_truck_factor f
     where f.truck_type = tt and f.material_code = new.material_code and f.valid_from <= new.work_date
     order by f.valid_from desc limit 1;
    if new.factor_used is null then
      raise exception 'No truck factor for % / % on %. Ask the admin to add it in settings.', coalesce(tt,'(no truck type)'), new.material_code, new.work_date;
    end if;
  end if;
  if new.loader_shift_id is not null and not exists
     (select 1 from public.ev_unit_shift l where l.id = new.loader_shift_id and l.work_date = new.work_date and l.shift_code = new.shift_code) then
    raise exception 'The loader shift does not match the trip date and shift.';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  -- workflow guard and audit on the event headers
  foreach t in array array['ev_unit_shift','ev_trip','ev_fuel_issue','ev_fuel_receipt','ev_fuel_dip','ev_stock_survey'] loop
    execute format('drop trigger if exists %I_guard on public.%I', t, t);
    execute format('create trigger %I_guard before insert or update on public.%I for each row execute function public.pd_entry_guard()', t, t);
  end loop;
  foreach t in array array['ev_unit_shift','ev_activity','ev_trip','ev_fuel_issue','ev_fuel_receipt','ev_fuel_dip','ev_stock_survey',
                           'pd_asset','pd_location','pd_activity_code','pd_operator','pd_fuel_tank','pd_stockpile_open'] loop
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.pd_audit_trg()', t, t);
  end loop;
  -- row level security: master tables admin writes; event tables foreman writes, nobody deletes
  foreach t in array array['pd_asset','pd_location','pd_activity_code','pd_operator','pd_fuel_tank','pd_stockpile_open'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select to authenticated using (public.pd_can_read())', t, t);
    execute format('drop policy if exists %I_admin on public.%I', t, t);
    execute format('create policy %I_admin on public.%I for all to authenticated using (public.pd_is_admin()) with check (public.pd_is_admin())', t, t);
  end loop;
  foreach t in array array['ev_unit_shift','ev_activity','ev_trip','ev_fuel_issue','ev_fuel_receipt','ev_fuel_dip','ev_stock_survey'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select to authenticated using (public.pd_can_read())', t, t);
    execute format('drop policy if exists %I_ins on public.%I', t, t);
    execute format('create policy %I_ins on public.%I for insert to authenticated with check (public.pd_can_enter())', t, t);
    execute format('drop policy if exists %I_upd on public.%I', t, t);
    execute format('create policy %I_upd on public.%I for update to authenticated using (public.pd_can_enter()) with check (public.pd_can_enter())', t, t);
  end loop;
end $$;

drop trigger if exists ev_unit_shift_hm on public.ev_unit_shift;
create trigger ev_unit_shift_hm before insert or update on public.ev_unit_shift for each row execute function public.pd_unit_shift_guard();
drop trigger if exists ev_activity_guard on public.ev_activity;
create trigger ev_activity_guard before insert or update on public.ev_activity for each row execute function public.pd_activity_guard();
drop trigger if exists ev_trip_factor on public.ev_trip;
create trigger ev_trip_factor before insert or update on public.ev_trip for each row execute function public.pd_trip_guard();

-- ---------------------------------------------------------------- derived: hours per unit shift
-- Rows with status draft are excluded everywhere below: a number counts once the foreman submits.
create or replace view public.pd_unit_shift_hours with (security_invoker = true) as
select us.id as unit_shift_id, us.work_date, us.shift_code, us.contractor_code, us.foreman_id, us.asset_code, ast.asset_group,
       us.status,
       extract(epoch from (us.shift_end - us.shift_start)) / 3600.0 as shift_h,
       coalesce(sum(a.h) filter (where c.category = 'E'), 0) as e_h,
       coalesce(sum(a.h) filter (where c.category = 'D'), 0) as d_h,
       coalesce(sum(a.h) filter (where c.category = 'B'), 0) as b_h,
       coalesce(sum(a.h) filter (where c.category = 'X'), 0) as x_h,
       coalesce(sum(a.h) filter (where c.engine_on), 0)      as engine_h,
       us.hm_start, us.hm_end, us.hm_end - us.hm_start as hm_delta
from public.ev_unit_shift us
join public.pd_asset ast on ast.asset_code = us.asset_code
left join lateral (select x.activity_code, extract(epoch from (x.end_at - x.start_at)) / 3600.0 as h
                     from public.ev_activity x where x.unit_shift_id = us.id and not x.is_deleted) a on true
left join public.pd_activity_code c on c.code = a.activity_code
where not us.is_deleted and us.status <> 'draft'
group by us.id, ast.asset_group;

-- Time not logged. Warn when it is more than 5 percent of the shift.
create or replace view public.pd_check_time_coverage with (security_invoker = true) as
select unit_shift_id, work_date, shift_code, asset_code, shift_h, e_h + d_h + b_h + x_h as logged_h,
       shift_h - (e_h + d_h + b_h + x_h) as unlogged_h,
       case when abs(shift_h - (e_h + d_h + b_h + x_h)) > 0.05 * shift_h then 'WARN' else 'OK' end as flag
from public.pd_unit_shift_hours;

-- PA, MA, UA, EU per unit shift, with the CAN formulas from the Excel calendar:
--   scheduled S = shift hours - not scheduled hours;  E effective;  D delay;  B breakdown
--   PA = (S - B) / S     MA = E / (E + B)     UA = E / (E + D)     EU = E / (E + D + B)
-- Never average the percentages: group figures use the summed hours (view below).
create or replace view public.pd_unit_shift_avail with (security_invoker = true) as
select h.*, h.shift_h - h.x_h as s_h,
       round(100 * (h.shift_h - h.x_h - h.b_h) / nullif(h.shift_h - h.x_h, 0), 1) as pa,
       round(100 * h.e_h / nullif(h.e_h + h.b_h, 0), 1) as ma,
       round(100 * h.e_h / nullif(h.e_h + h.d_h, 0), 1) as ua,
       round(100 * h.e_h / nullif(h.e_h + h.d_h + h.b_h, 0), 1) as eu
from public.pd_unit_shift_hours h;

create or replace view public.pd_group_avail_day with (security_invoker = true) as
select work_date, contractor_code, asset_group, count(*) as unit_shifts,
       sum(shift_h - x_h) as s_h, sum(e_h) as e_h, sum(d_h) as d_h, sum(b_h) as b_h,
       round(100 * sum(shift_h - x_h - b_h) / nullif(sum(shift_h - x_h), 0), 1) as pa,
       round(100 * sum(e_h) / nullif(sum(e_h + b_h), 0), 1) as ma,
       round(100 * sum(e_h) / nullif(sum(e_h + d_h), 0), 1) as ua,
       round(100 * sum(e_h) / nullif(sum(e_h + d_h + b_h), 0), 1) as eu,
       round(sum(e_h) / count(*), 2) as ewh_per_unit_shift
from public.pd_unit_shift_hours
group by work_date, contractor_code, asset_group;

-- Working hours and delays by category (the Excel WEWH sheet, now calculated from the unit logs).
create or replace view public.pd_delay_actual with (security_invoker = true) as
select us.work_date, us.contractor_code, ast.asset_group, c.delay_code,
       sum(extract(epoch from (a.end_at - a.start_at)) / 3600.0) as delay_h,
       round(sum(extract(epoch from (a.end_at - a.start_at)) / 3600.0) / count(distinct us.id), 2) as delay_h_per_unit_shift
from public.ev_activity a
join public.ev_unit_shift us on us.id = a.unit_shift_id
join public.pd_asset ast on ast.asset_code = us.asset_code
join public.pd_activity_code c on c.code = a.activity_code and c.category = 'D'
where not a.is_deleted and not us.is_deleted and us.status <> 'draft'
group by us.work_date, us.contractor_code, ast.asset_group, c.delay_code;

-- Hour meter against logged engine hours. Warn when they differ by more than 10 percent.
create or replace view public.pd_check_hour_meter with (security_invoker = true) as
select unit_shift_id, work_date, shift_code, asset_code, hm_delta, engine_h,
       round(100 * (hm_delta - engine_h) / nullif(engine_h, 0), 1) as diff_pct,
       case when hm_delta is null then 'NO METER'
            when engine_h = 0 and hm_delta > 0.2 then 'WARN'
            when abs(hm_delta - engine_h) > 0.1 * greatest(engine_h, 0.1) then 'WARN' else 'OK' end as flag
from public.pd_unit_shift_hours;

-- ---------------------------------------------------------------- derived: production
create or replace view public.pd_location_pit with (security_invoker = true) as
with recursive t as (
  select location_code, location_code as pit_code from public.pd_location where kind = 'pit'
  union all
  select l.location_code, t.pit_code from public.pd_location l join t on l.parent_code = t.location_code
) select * from t;

create or replace view public.pd_production_day with (security_invoker = true) as
select tr.work_date, tr.contractor_code, lp.pit_code, tr.material_code, tr.grade_class,
       sum(tr.trips) as trips, sum(tr.qty) as qty,                   -- BCM for overburden, wet tonnes otherwise
       sum(case when tr.moisture_pct is not null then round(tr.qty * (1 - tr.moisture_pct/100), 3) end) as qty_dry
from public.ev_trip tr
left join public.pd_location_pit lp on lp.location_code = tr.source_location
where not tr.is_deleted and tr.status <> 'draft'
group by tr.work_date, tr.contractor_code, lp.pit_code, tr.material_code, tr.grade_class;

create or replace view public.pd_production_roll with (security_invoker = true) as
with w as (select coalesce((select value::int from public.pd_setting where key = 'first_day_of_week'), 6) as fdow)
select d.*,
  (d.work_date - ((extract(dow from d.work_date)::int - w.fdow + 7) % 7))::date as week_start,
  sum(d.qty) over (partition by d.contractor_code, d.pit_code, d.material_code, d.grade_class,
        (d.work_date - ((extract(dow from d.work_date)::int - w.fdow + 7) % 7)) order by d.work_date) as wtd,
  sum(d.qty) over (partition by d.contractor_code, d.pit_code, d.material_code, d.grade_class,
        date_trunc('month', d.work_date) order by d.work_date) as mtd,
  sum(d.qty) over (partition by d.contractor_code, d.pit_code, d.material_code, d.grade_class,
        date_trunc('year', d.work_date) order by d.work_date) as ytd
from public.pd_production_day d cross join w;

-- Plan against actual per day. Plan from pd_plan (pit empty = not split by pit).
create or replace view public.pd_plan_vs_actual with (security_invoker = true) as
select p.work_date, p.contractor_code, p.kind, p.pit_code, p.plan_value,
       coalesce(sum(d.qty), 0) as actual,
       round(100 * coalesce(sum(d.qty), 0) / nullif(p.plan_value, 0), 1) as pct_of_plan
from public.pd_plan p
left join public.pd_production_day d
  on d.work_date = p.work_date and d.contractor_code = p.contractor_code
 and (p.pit_code = '' or d.pit_code = p.pit_code)
 and ((p.kind = 'ob' and d.material_code = 'overburden')
   or (p.kind = 'lgo' and d.grade_class = 'LGO') or (p.kind = 'mgo' and d.grade_class = 'MGO')
   or (p.kind = 'hgo' and d.grade_class = 'HGO') or (p.kind = 'soil' and d.material_code = 'soil')
   or (p.kind = 'quarry' and d.material_code = 'quarry'))
group by p.work_date, p.contractor_code, p.kind, p.pit_code, p.plan_value;

-- ---------------------------------------------------------------- derived: stockpile book balance and checks
create or replace view public.pd_stock_book with (security_invoker = true) as
with mv as (
  select tr.work_date, tr.dest_location as stockpile_code, tr.grade_class, sum(tr.qty) as in_t, 0::numeric as out_t
    from public.ev_trip tr join public.pd_location l on l.location_code = tr.dest_location and l.kind = 'stockpile'
   where not tr.is_deleted and tr.status <> 'draft' and tr.grade_class is not null group by 1,2,3
  union all
  select tr.work_date, tr.source_location, tr.grade_class, 0::numeric, sum(tr.qty)
    from public.ev_trip tr join public.pd_location l on l.location_code = tr.source_location and l.kind = 'stockpile'
   where not tr.is_deleted and tr.status <> 'draft' and tr.grade_class is not null group by 1,2,3
), day as (
  select work_date, stockpile_code, grade_class, sum(in_t) as in_t, sum(out_t) as out_t from mv group by 1,2,3
)
select d.work_date, d.stockpile_code, d.grade_class, d.in_t, d.out_t,
       coalesce(o.tonnes, 0) + sum(d.in_t - d.out_t) over (partition by d.stockpile_code, d.grade_class order by d.work_date) as book_closing_t
from day d
left join public.pd_stockpile_open o on o.stockpile_code = d.stockpile_code and o.grade_class = d.grade_class
where o.as_of_date is null or d.work_date > o.as_of_date;

-- C4: survey against book, warn above 5 percent. A survey on a date with no movement is compared with the last book figure.
create or replace view public.pd_check_survey_vs_book with (security_invoker = true) as
select s.work_date, s.stockpile_code, s.grade_class, s.survey_t, b.book_closing_t,
       round(100 * (s.survey_t - b.book_closing_t) / nullif(b.book_closing_t, 0), 1) as diff_pct,
       case when b.book_closing_t is null then 'NO BOOK'
            when abs(s.survey_t - b.book_closing_t) / nullif(b.book_closing_t, 0) > 0.05 then 'WARN' else 'OK' end as flag
from public.ev_stock_survey s
left join lateral (select x.book_closing_t from public.pd_stock_book x
                    where x.stockpile_code = s.stockpile_code and x.grade_class = s.grade_class and x.work_date <= s.work_date
                    order by x.work_date desc limit 1) b on true
where not s.is_deleted and s.status <> 'draft';

-- Trips against the truck's own log: hauling hours must exist; no trips inside a breakdown segment.
create or replace view public.pd_check_trip_vs_log with (security_invoker = true) as
select t.id as trip_id, t.work_date, t.shift_code, ts.asset_code as truck, t.trips,
       coalesce(h.haul_h, 0) as logged_haul_h,
       coalesce(bd.n, 0) as breakdown_overlaps,
       case when coalesce(h.haul_h, 0) = 0 or coalesce(bd.n, 0) > 0 then 'WARN' else 'OK' end as flag
from public.ev_trip t
join public.ev_unit_shift ts on ts.id = t.truck_shift_id
left join lateral (select sum(extract(epoch from (a.end_at - a.start_at)) / 3600.0) as haul_h
                     from public.ev_activity a join public.pd_activity_code c on c.code = a.activity_code
                    where a.unit_shift_id = t.truck_shift_id and c.produces = 'haul' and not a.is_deleted) h on true
left join lateral (select count(*) as n
                     from public.ev_activity a join public.pd_activity_code c on c.code = a.activity_code
                    where a.unit_shift_id = t.truck_shift_id and c.category = 'B' and not a.is_deleted
                      and t.first_at is not null and t.last_at is not null
                      and tstzrange(a.start_at, a.end_at) && tstzrange(t.first_at, t.last_at, '[]')) bd on true
where not t.is_deleted and t.status <> 'draft';

-- ---------------------------------------------------------------- derived: fuel
create or replace view public.pd_fuel_shift with (security_invoker = true) as
select h.unit_shift_id, h.work_date, h.shift_code, h.asset_code, h.asset_group,
       sum(f.litres) as litres, h.engine_h, h.hm_delta,
       round(sum(f.litres) / nullif(h.engine_h, 0), 1) as litres_per_engine_h
from public.pd_unit_shift_hours h
join public.ev_fuel_issue f on f.asset_code = h.asset_code and f.work_date = h.work_date and f.shift_code = h.shift_code
where not f.is_deleted and f.status <> 'draft'
group by h.unit_shift_id, h.work_date, h.shift_code, h.asset_code, h.asset_group, h.engine_h, h.hm_delta;

-- Tank book = last dip + receipts - issues since the dip. Compare with the next dip.
create or replace view public.pd_fuel_tank_book with (security_invoker = true) as
select z.tank_code, z.dip_at, z.dip_l, z.received_l, z.issued_l, z.dip_l + z.received_l - z.issued_l as book_l
from (
  select k.tank_code, d.dip_at, d.litres as dip_l,
         coalesce((select sum(r.litres) from public.ev_fuel_receipt r where r.tank_code = k.tank_code and r.received_at > d.dip_at and not r.is_deleted and r.status <> 'draft'), 0) as received_l,
         coalesce((select sum(i.litres) from public.ev_fuel_issue i where i.tank_code = k.tank_code and i.issued_at > d.dip_at and not i.is_deleted and i.status <> 'draft'), 0) as issued_l
    from public.pd_fuel_tank k
    join lateral (select x.* from public.ev_fuel_dip x where x.tank_code = k.tank_code and not x.is_deleted and x.status <> 'draft'
                   order by x.dip_at desc limit 1) d on true
) z;

grant select on public.pd_unit_shift_hours, public.pd_check_time_coverage, public.pd_unit_shift_avail, public.pd_group_avail_day,
  public.pd_delay_actual, public.pd_check_hour_meter, public.pd_location_pit, public.pd_production_day, public.pd_production_roll,
  public.pd_plan_vs_actual, public.pd_stock_book, public.pd_check_survey_vs_book, public.pd_check_trip_vs_log,
  public.pd_fuel_shift, public.pd_fuel_tank_book to authenticated;

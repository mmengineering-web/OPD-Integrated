-- OPD production, part 7: tables for F06 (samples, assays), F08 (HSE counts, hazards) and F09 (manpower, works progress).
-- F07 uses ev_stock_survey (prod_02); F10 is a report over the other forms and has no table.
-- Run after prod_06_sync.sql. Safe to run twice. Same pattern as the other ev_* tables: client_id, status, soft delete,
-- the workflow guard (pd_entry_guard), the audit trigger and RLS (read all roles, foremen insert and update, nobody deletes).

-- F06 sample taken in the field (grade control, stockpile, duplicate). Grades come later in ev_assay, from the lab.
create table if not exists public.ev_sample (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null, shift_code text not null,
  sample_no text not null check (btrim(sample_no) <> ''),
  sample_type text not null check (sample_type in ('GC','STOCKPILE','DUPLICATE')),
  location_code text not null references public.pd_location(location_code),
  material_code text, grade_class text check (grade_class in ('LGO','MGO','HGO','LGOB')),
  increments integer not null check (increments > 0),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists ev_sample_no on public.ev_sample (upper(sample_no)) where not is_deleted;
create index if not exists ev_sample_day on public.ev_sample(work_date);

-- F06 lab result of one sample. Percent values 0 to 100; empty when not measured (never 0).
create table if not exists public.ev_assay (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null,                       -- assay date
  sample_id uuid not null references public.ev_sample(id),
  moisture_pct numeric check (moisture_pct between 0 and 100),
  ni_pct numeric check (ni_pct between 0 and 100), fe_pct numeric check (fe_pct between 0 and 100),
  co_pct numeric check (co_pct between 0 and 100), mgo_pct numeric check (mgo_pct between 0 and 100),
  sio2_pct numeric check (sio2_pct between 0 and 100),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (ni_pct is not null or fe_pct is not null or moisture_pct is not null)
);
create unique index if not exists ev_assay_one on public.ev_assay (sample_id) where not is_deleted;

-- An assay is not dated before its sample.
create or replace function public.pd_assay_guard() returns trigger language plpgsql set search_path = public as $$
declare d date;
begin
  select work_date into d from public.ev_sample where id = new.sample_id;
  if d is not null and new.work_date < d then raise exception 'The assay date is before the sample date.'; end if;
  return new;
end $$;
revoke execute on function public.pd_assay_guard() from public, anon, authenticated;
drop trigger if exists ev_assay_dates on public.ev_assay;
create trigger ev_assay_dates before insert or update on public.ev_assay for each row execute function public.pd_assay_guard();

-- F08 HSE counts per date and shift (site-wide). Counts are whole numbers, 0 or more.
create table if not exists public.ev_hse_day (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null, shift_code text not null,
  near_miss integer not null default 0 check (near_miss >= 0),
  first_aid integer not null default 0 check (first_aid >= 0),
  medical_treatment integer not null default 0 check (medical_treatment >= 0),
  lost_time integer not null default 0 check (lost_time >= 0),
  property_damage integer not null default 0 check (property_damage >= 0),
  fire_case integer not null default 0 check (fire_case >= 0),
  env_case integer not null default 0 check (env_case >= 0),
  fatality integer not null default 0 check (fatality >= 0),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists ev_hse_day_dup on public.ev_hse_day (work_date, shift_code) where not is_deleted;

-- F08 hazard report (approved CDSM rule P8: location, category, description, action, owner and due date are required).
create table if not exists public.ev_hazard (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null, shift_code text not null,
  location_code text not null references public.pd_location(location_code),
  asset_code text references public.pd_asset(asset_code),
  category text not null, risk_level text not null check (risk_level in ('low','medium','high','extreme')),
  description text not null check (btrim(description) <> ''),
  action text not null check (btrim(action) <> ''),
  owner text not null check (btrim(owner) <> ''),
  due_date date not null check (due_date >= work_date),
  repair_status text not null default 'open' check (repair_status in ('open','in_progress','closed')),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists ev_hazard_day on public.ev_hazard(work_date);

-- F09 staff headcount per date, shift, contractor and role. Total = headcount; joiners and leavers are shown apart (as in the Excel).
create table if not exists public.ev_manpower (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null, shift_code text not null, contractor_code text not null, role_code text not null,
  headcount integer not null check (headcount >= 0),
  joiners integer not null default 0 check (joiners >= 0),
  leavers integer not null default 0 check (leavers >= 0),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists ev_manpower_dup on public.ev_manpower (work_date, shift_code, contractor_code, role_code) where not is_deleted;

-- F09 works (construction) progress per date, location and work item. Progress 0 to 100 (Excel rule).
create table if not exists public.ev_work_progress (
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null,
  location_code text not null references public.pd_location(location_code),
  work_item text not null check (btrim(work_item) <> ''),
  category text not null,
  qty numeric check (qty >= 0), uom text,
  progress_pct numeric not null check (progress_pct between 0 and 100),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists ev_work_progress_dup on public.ev_work_progress (work_date, location_code, lower(work_item)) where not is_deleted;

do $$
declare t text;
begin
  foreach t in array array['ev_sample','ev_assay','ev_hse_day','ev_hazard','ev_manpower','ev_work_progress'] loop
    execute format('drop trigger if exists %I_guard on public.%I', t, t);
    execute format('create trigger %I_guard before insert or update on public.%I for each row execute function public.pd_entry_guard()', t, t);
    execute format('drop trigger if exists %I_audit on public.%I', t, t);
    execute format('create trigger %I_audit after insert or update or delete on public.%I for each row execute function public.pd_audit_trg()', t, t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I_read on public.%I', t, t);
    execute format('create policy %I_read on public.%I for select to authenticated using (public.pd_can_read())', t, t);
    execute format('drop policy if exists %I_ins on public.%I', t, t);
    execute format('create policy %I_ins on public.%I for insert to authenticated with check (public.pd_can_enter())', t, t);
    execute format('drop policy if exists %I_upd on public.%I', t, t);
    execute format('create policy %I_upd on public.%I for update to authenticated using (public.pd_can_enter()) with check (public.pd_can_enter())', t, t);
    execute format('grant select, insert, update on public.%I to authenticated', t);   -- never deleted, only flagged
  end loop;
end $$;

-- Starter lists for the new forms (the app seeds the same ones locally). Existing rows are never overwritten.
insert into public.pd_list_item (list_key, code, label, sort_order) values
  ('hazard_category', 'UNSAFE_ACT', 'Unsafe act', 10),
  ('hazard_category', 'UNSAFE_COND', 'Unsafe condition', 20),
  ('hazard_category', 'ROAD', 'Road and traffic', 30),
  ('hazard_category', 'EQUIPMENT', 'Equipment', 40),
  ('hazard_category', 'ENVIRONMENT', 'Environment', 50),
  ('hazard_category', 'OTHER', 'Other', 60),
  ('mp_role', 'MANAGER', 'Manager', 10),
  ('mp_role', 'SPT', 'Superintendent', 20),
  ('mp_role', 'SPV', 'Supervisor', 30),
  ('mp_role', 'FOREMAN', 'Foreman', 40),
  ('mp_role', 'OPERATOR', 'Operator', 50),
  ('mp_role', 'DRIVER', 'Driver', 60),
  ('mp_role', 'MECHANIC', 'Mechanic', 70),
  ('mp_role', 'HELPER', 'Helper', 80),
  ('mp_role', 'OTHER', 'Other', 90),
  ('work_category', 'ROAD', 'Road', 10),
  ('work_category', 'BRIDGE', 'Bridge', 20),
  ('work_category', 'JETTY', 'Jetty', 30),
  ('work_category', 'STOCKPILE', 'Stockpile pad (ETO / EFO)', 40),
  ('work_category', 'BUILDING', 'Building', 50),
  ('work_category', 'INFRA', 'Infrastructure', 60),
  ('work_category', 'OTHER', 'Other', 70)
on conflict (list_key, code) do nothing;

insert into public.pd_setting (key, value) values
  ('gc_min_increments', '10'),     -- warn when a sample has fewer increments (sampling plan; placeholder until the site sets it)
  ('assay_wait_days', '3')         -- warn when a sample waits longer than this for its assay (C7)
on conflict (key) do nothing;

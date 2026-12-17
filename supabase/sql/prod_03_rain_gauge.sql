-- F05 Weather: server table for the app's local ev_rain_gauge.
-- Rain and slippery hours are not stored here: they come from the rain and slippery delays in ev_activity (F02).
-- Run after prod_02_fleet_core.sql. Same pattern as the other ev_* tables (client_id, status, soft delete).
create table if not exists public.ev_rain_gauge (            -- rain gauge reading
  id uuid primary key default gen_random_uuid(),
  client_id uuid unique,
  work_date date not null, shift_code text not null,
  location_code text not null references public.pd_location(location_code),
  read_at timestamptz not null,
  rainfall_mm numeric not null check (rainfall_mm >= 0 and rainfall_mm <= 500),
  remark text,
  status text not null default 'draft' check (status in ('draft','submitted','checked','approved','returned')),
  edit_reason text, submitted_by uuid, device_time timestamptz,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists ev_rain_gauge_day on public.ev_rain_gauge(work_date);

drop trigger if exists ev_rain_gauge_guard on public.ev_rain_gauge;
create trigger ev_rain_gauge_guard before insert or update on public.ev_rain_gauge for each row execute function public.pd_entry_guard();
drop trigger if exists ev_rain_gauge_audit on public.ev_rain_gauge;
create trigger ev_rain_gauge_audit after insert or update or delete on public.ev_rain_gauge for each row execute function public.pd_audit_trg();
alter table public.ev_rain_gauge enable row level security;
drop policy if exists ev_rain_gauge_read on public.ev_rain_gauge;
create policy ev_rain_gauge_read on public.ev_rain_gauge for select to authenticated using (public.pd_can_read());
drop policy if exists ev_rain_gauge_ins on public.ev_rain_gauge;
create policy ev_rain_gauge_ins on public.ev_rain_gauge for insert to authenticated with check (public.pd_can_enter());
drop policy if exists ev_rain_gauge_upd on public.ev_rain_gauge;
create policy ev_rain_gauge_upd on public.ev_rain_gauge for update to authenticated using (public.pd_can_enter()) with check (public.pd_can_enter());

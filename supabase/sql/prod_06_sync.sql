-- OPD production, part 6: what the app's sync needs. Run after prod_05_hardening.sql. Safe to run twice.

-- 1. Time segments of one unit shift may not overlap, checked at commit: a foreman who moves two segments
--    saves them one by one, and the first save would otherwise clash with the second segment's old time.
alter table public.ev_activity drop constraint if exists ev_activity_no_overlap;
alter table public.ev_activity add constraint ev_activity_no_overlap
  exclude using gist (unit_shift_id with =, tstzrange(start_at, end_at) with &&) where (not is_deleted)
  deferrable initially deferred;

-- 2. One unit shift (F01) and its time segments (F02) in one transaction. A submitted shift locks its segments,
--    so the shift is written with its editable status first, then the segments, then the status the foreman chose.
--    Runs as the caller: RLS, the workflow guard and every check still apply. p_acts may be empty.
create or replace function public.pd_push_shift(p_shift jsonb, p_acts jsonb default '[]'::jsonb) returns void
language plpgsql security invoker set search_path = public as $$
declare
  s public.ev_unit_shift := jsonb_populate_record(null::public.ev_unit_shift, p_shift);
  o public.ev_unit_shift;
  target text := coalesce(nullif(s.status, ''), 'draft');
begin
  select * into o from public.ev_unit_shift where id = s.id;
  if not found then
    insert into public.ev_unit_shift (id, client_id, work_date, shift_code, contractor_code, foreman_id, asset_code, operator_id,
      shift_start, shift_end, hm_start, hm_end, remark, status, edit_reason, device_time, is_deleted, created_at)
    values (s.id, s.client_id, s.work_date, s.shift_code, s.contractor_code, s.foreman_id, s.asset_code, s.operator_id,
      s.shift_start, s.shift_end, s.hm_start, s.hm_end, s.remark, 'draft', s.edit_reason, s.device_time, coalesce(s.is_deleted, false), coalesce(s.created_at, now()));
  elsif (o.work_date, o.shift_code, o.contractor_code, o.foreman_id, o.asset_code, o.operator_id, o.shift_start, o.shift_end,
         o.hm_start, o.hm_end, o.remark, o.edit_reason, o.is_deleted)
        is distinct from
        (s.work_date, s.shift_code, s.contractor_code, s.foreman_id, s.asset_code, s.operator_id, s.shift_start, s.shift_end,
         s.hm_start, s.hm_end, s.remark, s.edit_reason, coalesce(s.is_deleted, false)) then
    update public.ev_unit_shift set work_date = s.work_date, shift_code = s.shift_code, contractor_code = s.contractor_code,
      foreman_id = s.foreman_id, asset_code = s.asset_code, operator_id = s.operator_id, shift_start = s.shift_start,
      shift_end = s.shift_end, hm_start = s.hm_start, hm_end = s.hm_end, remark = s.remark, edit_reason = s.edit_reason,
      device_time = s.device_time, is_deleted = coalesce(s.is_deleted, false)
    where id = s.id;
  end if;

  insert into public.ev_activity (id, client_id, unit_shift_id, start_at, end_at, activity_code, location_code, work_item,
    breakdown_note, remark, is_deleted, created_at)
  select a.id, a.client_id, s.id, a.start_at, a.end_at, a.activity_code, a.location_code, a.work_item,
    a.breakdown_note, a.remark, coalesce(a.is_deleted, false), coalesce(a.created_at, now())
  from jsonb_populate_recordset(null::public.ev_activity, coalesce(p_acts, '[]'::jsonb)) a
  on conflict (id) do update set start_at = excluded.start_at, end_at = excluded.end_at, activity_code = excluded.activity_code,
    location_code = excluded.location_code, work_item = excluded.work_item, breakdown_note = excluded.breakdown_note,
    remark = excluded.remark, is_deleted = excluded.is_deleted
  where public.ev_activity.unit_shift_id = s.id;      -- a segment never moves to another shift

  if target is distinct from (select status from public.ev_unit_shift where id = s.id) then
    update public.ev_unit_shift set status = target where id = s.id;
  end if;
end $$;
revoke execute on function public.pd_push_shift(jsonb, jsonb) from public, anon;
grant execute on function public.pd_push_shift(jsonb, jsonb) to authenticated;

-- 3. Table privileges. Newer Supabase projects no longer grant them by default, so without these every API call is refused
--    before RLS runs. RLS still decides which rows each role may read or write.
grant select on public.op_profile to authenticated;
grant select on public.pd_audit to authenticated;
do $$
declare t text;
begin
  foreach t in array array['pd_list_item','pd_foreman','pd_truck_factor','pd_setting','pd_spo','pd_spo_delay','pd_calendar','pd_plan',
                           'pd_asset','pd_location','pd_activity_code','pd_operator','pd_fuel_tank','pd_stockpile_open'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);   -- policies: read all roles, write admins
  end loop;
  foreach t in array array['ev_unit_shift','ev_activity','ev_trip','ev_fuel_issue','ev_fuel_receipt','ev_fuel_dip','ev_stock_survey','ev_rain_gauge'] loop
    execute format('grant select, insert, update on public.%I to authenticated', t);           -- events are never deleted, only flagged
  end loop;
end $$;

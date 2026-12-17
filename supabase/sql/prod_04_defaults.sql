-- OPD production, part 4: starter data and server-side updated_at. Run after prod_03_rain_gauge.sql. Safe to run twice.
-- Generated from src/lib/prod/defs.js (the same defaults the app seeds locally). Existing rows are never overwritten.

insert into public.pd_activity_code (code, label, category, delay_code, breakdown_kind, engine_on, produces, needs_location, is_active) values
  ('LOAD', 'Loading', 'E', null, null, true, 'load', true, true),
  ('DIG', 'Digging / cutting', 'E', null, null, true, 'dig', true, true),
  ('HAUL', 'Hauling', 'E', null, null, true, 'haul', false, true),
  ('DUMP', 'Dumping', 'E', null, null, true, 'dump', true, true),
  ('SPREAD', 'Spreading / dozing', 'E', null, null, true, 'spread', true, true),
  ('SUPPORT', 'Support work (road, grader, compactor)', 'E', null, null, true, 'support', true, true),
  ('CONSTR', 'Construction', 'E', null, null, true, 'construction', true, true),
  ('D-RAIN', 'Rain', 'D', 'rain', null, false, 'none', false, true),
  ('D-SLIPPERY', 'Slippery road', 'D', 'slippery', null, false, 'none', false, true),
  ('D-DAILY_MEETING', 'Daily meeting', 'D', 'daily_meeting', null, false, 'none', false, true),
  ('D-SAFETY_TALK', 'Safety talk', 'D', 'safety_talk', null, false, 'none', false, true),
  ('D-FRIDAY_PRAY', 'Friday prayer', 'D', 'friday_pray', null, false, 'none', false, true),
  ('D-REST_MEAL', 'Rest and meal', 'D', 'rest_meal', null, false, 'none', false, true),
  ('D-REFUEL_P2H', 'Refuel and P2H', 'D', 'refuel_p2h', null, true, 'none', false, true),
  ('D-RELOCATION', 'Relocation', 'D', 'relocation', null, true, 'none', false, true),
  ('D-PREPARE_POINT', 'Prepare work point', 'D', 'prepare_point', null, true, 'none', false, true),
  ('D-SHIFT_CHANGE', 'Shift change', 'D', 'shift_change', null, false, 'none', false, true),
  ('D-SURVEY_GC', 'Survey and grade control', 'D', 'survey_gc', null, false, 'none', false, true),
  ('D-TOWER_LAMP', 'Tower lamp', 'D', 'tower_lamp', null, false, 'none', false, true),
  ('D-BREAK_FASTING', 'Break fasting', 'D', 'break_fasting', null, false, 'none', false, true),
  ('D-OTHERS', 'Others', 'D', 'others', null, false, 'none', false, true),
  ('BD-SCH', 'Breakdown, scheduled service', 'B', null, 'scheduled', false, 'none', false, true),
  ('BD-UNS', 'Breakdown, unscheduled', 'B', null, 'unscheduled', false, 'none', false, true),
  ('BD-ACC', 'Breakdown, accident', 'B', null, 'accident', false, 'none', false, true),
  ('X-NOOP', 'Not scheduled (no operator, no work)', 'X', null, null, false, 'none', false, true)
on conflict (code) do nothing;

insert into public.pd_list_item (list_key, code, label, sort_order) values
  ('shift', 'DAY', 'Day', 10),
  ('shift', 'NIGHT', 'Night', 20),
  ('material', 'overburden', 'Overburden', 10),
  ('material', 'limonite', 'Limonite', 20),
  ('material', 'saprolite', 'Saprolite', 30),
  ('material', 'waste', 'Waste', 40),
  ('material', 'soil', 'Soil', 50),
  ('material', 'quarry', 'Quarry', 60),
  ('asset_group', 'EXC', 'Excavator', 10),
  ('asset_group', 'DT', 'Dump truck', 20),
  ('asset_group', 'DOZER', 'Dozer', 30),
  ('asset_group', 'GRADER', 'Grader', 40),
  ('asset_group', 'COMPAC', 'Compactor', 50),
  ('asset_group', 'BREAKER', 'Breaker', 60),
  ('asset_group', 'FT', 'Fuel truck', 70),
  ('asset_group', 'WT', 'Water truck', 80),
  ('asset_group', 'LV', 'Light vehicle', 90),
  ('asset_group', 'LT', 'Light tower', 100)
on conflict (list_key, code) do nothing;

insert into public.pd_setting (key, value) values
  ('hm_tolerance_pct', '10'),
  ('coverage_tolerance_pct', '5'),
  ('survey_tolerance_pct', '5'),
  ('fuel_tank_tolerance_pct', '2'),
  ('first_day_of_week', '6'),
  ('default_shift_hours', '12'),
  ('pa_target_pct', '90'),
  ('ma_target_pct', '85'),
  ('ua_target_pct', '80'),
  ('eu_target_pct', '70')
on conflict (key) do nothing;

-- The server stamps updated_at on every master row, so the app can pull only what changed since its last sync.
do $$
declare t text;
begin
  foreach t in array array['pd_list_item','pd_foreman','pd_truck_factor','pd_setting','pd_spo','pd_spo_delay','pd_calendar','pd_plan',
                           'pd_asset','pd_location','pd_activity_code','pd_operator','pd_fuel_tank','pd_stockpile_open'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before insert or update on public.%I for each row execute function public.pd_touch()', t, t);
  end loop;
end $$;

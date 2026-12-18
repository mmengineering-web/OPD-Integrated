// Production sync: sends this device's outbox to the site's production project, then pulls settings and recent entries.
// Same idea as Exploration (src/lib/core/sync.js), but no module state: the caller passes the local database module (D)
// and a signed-in supabase-js client, so tests can pass fakes. Server schema: supabase/sql/prod_01 to prod_06.
//
// Order matters on the server: settings before the entries that point at them (foreman, unit, location ...), a unit shift
// before its trips and fuel. A unit shift and its time segments go together through pd_push_shift (one transaction),
// because a submitted shift no longer accepts segments.

/** Server columns per table. Anything else on a local row (qty, labels, helpers) is never sent. qty of ev_trip is computed by the server. */
export const COLS = {
  pd_list_item: ['list_key', 'code', 'label', 'parent_code', 'sort_order', 'is_active'],
  pd_setting: ['key', 'value'],
  pd_activity_code: ['code', 'label', 'category', 'delay_code', 'breakdown_kind', 'engine_on', 'produces', 'needs_location', 'is_active'],
  pd_location: ['location_code', 'name', 'kind', 'parent_code', 'is_active'],
  pd_asset: ['asset_code', 'asset_group', 'truck_type', 'contractor_code', 'has_hour_meter', 'is_active'],
  pd_foreman: ['id', 'full_name', 'contractor_code', 'user_id', 'is_active'],
  pd_operator: ['id', 'full_name', 'contractor_code', 'is_active'],
  pd_fuel_tank: ['tank_code', 'location_code', 'capacity_l', 'is_active'],
  pd_stockpile_open: ['stockpile_code', 'grade_class', 'as_of_date', 'tonnes'],
  pd_truck_factor: ['truck_type', 'material_code', 'factor', 'valid_from'],
  pd_spo: ['contractor_code', 'shifts_per_day', 'hours_per_shift', 'breakdown_hours', 'slippery_factor'],
  pd_spo_delay: ['contractor_code', 'delay_code', 'minutes'],
  pd_calendar: ['contractor_code', 'work_date', 'day_off', 'rain_hour', 'survey_gc_hour', 'break_fasting_hour', 'others_hour'],
  pd_plan: ['contractor_code', 'work_date', 'kind', 'pit_code', 'plan_value'],
  ev_unit_shift: ['id', 'client_id', 'work_date', 'shift_code', 'contractor_code', 'foreman_id', 'asset_code', 'operator_id', 'shift_start', 'shift_end',
    'hm_start', 'hm_end', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_activity: ['id', 'client_id', 'unit_shift_id', 'start_at', 'end_at', 'activity_code', 'location_code', 'work_item', 'breakdown_note', 'remark', 'is_deleted', 'created_at'],
  ev_trip: ['id', 'client_id', 'work_date', 'shift_code', 'contractor_code', 'foreman_id', 'truck_shift_id', 'loader_shift_id', 'source_location', 'dest_location',
    'material_code', 'grade_class', 'trips', 'first_at', 'last_at', 'factor_used', 'moisture_pct', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_fuel_receipt: ['id', 'client_id', 'work_date', 'tank_code', 'received_at', 'litres', 'delivery_note', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_fuel_dip: ['id', 'client_id', 'work_date', 'tank_code', 'dip_at', 'litres', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_fuel_issue: ['id', 'client_id', 'work_date', 'shift_code', 'contractor_code', 'foreman_id', 'asset_code', 'tank_code', 'issued_at', 'litres', 'hm_at_issue',
    'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_stock_survey: ['id', 'client_id', 'work_date', 'stockpile_code', 'grade_class', 'survey_t', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_rain_gauge: ['id', 'client_id', 'work_date', 'shift_code', 'location_code', 'read_at', 'rainfall_mm', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_sample: ['id', 'client_id', 'work_date', 'shift_code', 'sample_no', 'sample_type', 'location_code', 'material_code', 'grade_class', 'increments', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_assay: ['id', 'client_id', 'work_date', 'sample_id', 'moisture_pct', 'ni_pct', 'fe_pct', 'co_pct', 'mgo_pct', 'sio2_pct', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_hse_day: ['id', 'client_id', 'work_date', 'shift_code', 'near_miss', 'first_aid', 'medical_treatment', 'lost_time', 'property_damage', 'fire_case', 'env_case', 'fatality', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_hazard: ['id', 'client_id', 'work_date', 'shift_code', 'location_code', 'asset_code', 'category', 'risk_level', 'description', 'action', 'owner', 'due_date', 'repair_status', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_manpower: ['id', 'client_id', 'work_date', 'shift_code', 'contractor_code', 'role_code', 'headcount', 'joiners', 'leavers', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
  ev_work_progress: ['id', 'client_id', 'work_date', 'location_code', 'work_item', 'category', 'qty', 'uom', 'progress_pct', 'remark', 'status', 'edit_reason', 'device_time', 'is_deleted', 'created_at'],
};
// settings first (pd_location before what sits on it, pd_spo before pd_spo_delay), then entries
export const MASTER_ORDER = ['pd_list_item', 'pd_setting', 'pd_activity_code', 'pd_location', 'pd_asset', 'pd_foreman', 'pd_operator', 'pd_fuel_tank',
  'pd_stockpile_open', 'pd_truck_factor', 'pd_spo', 'pd_spo_delay', 'pd_calendar', 'pd_plan'];
// after unit shifts; a sample before its assay
export const EVENT_ORDER = ['ev_trip', 'ev_fuel_receipt', 'ev_fuel_dip', 'ev_fuel_issue', 'ev_stock_survey', 'ev_rain_gauge',
  'ev_sample', 'ev_assay', 'ev_hse_day', 'ev_hazard', 'ev_manpower', 'ev_work_progress'];
/** Entries newer than this many days are pulled to the device (older ones stay on the server; reports read them there). */
export const PULL_DAYS = 14;
const CHUNK = 200;

/** The row as the server takes it: known columns only, the key columns of a plan never null. */
export function payload(tbl, rec) {
  const out = {};
  for (const c of COLS[tbl]) if (rec[c] !== undefined) out[c] = rec[c];
  if (tbl === 'pd_plan' && out.pit_code == null) out.pit_code = '';
  return out;
}

/** Parents before children, so a block never arrives before its pit. */
export function byDepth(rows) {
  const by = new Map(rows.map((r) => [r.location_code, r]));
  const depth = (r, n = 0) => (r?.parent_code && by.has(r.parent_code) && n < 20 ? depth(by.get(r.parent_code), n + 1) + 1 : 0);
  return [...rows].sort((a, b) => depth(a) - depth(b));
}

export const isNet = (e) => /fetch|network|timeout|load failed|offline/i.test(String(e?.message || e));
export const isAuth = (e) => e?.status === 401 || /jwt|token|not authenticated|PGRST301/i.test(`${e?.code || ''} ${e?.message || ''}`);
const conflictOf = (PK, tbl) => [PK[tbl]].flat().join(',');
const ok = ({ error }) => { if (error) throw error; };

/**
 * Send every outbox entry. A refused row (a rule on the server, a missing setting) is marked with the server's message
 * and the rest still go; a network or sign-in problem stops the run and keeps everything queued.
 * Returns { sent, failed }.
 */
export async function push(D, client) {
  const db = D.db;
  const items = await db.outbox.toArray();
  const byTbl = new Map();
  for (const it of items) byTbl.set(it.tbl, [...(byTbl.get(it.tbl) || []), it]);
  let sent = 0, failed = 0;
  // the outbox keeps a multi-column key joined with '|' (pkOf); Dexie reads such a row with the array of its values
  const recOf = (tbl, id) => db[tbl].get(Array.isArray(D.PK[tbl]) ? String(id).split('|') : id);

  // an entry leaves the outbox only when the row was not changed again while it was on its way
  const done = async (pairs) => {
    for (const [it, rec] of pairs) {
      const cur = await recOf(it.tbl, it.rec_id);
      if (!cur || cur.updated_at === rec.updated_at) { await db.outbox.delete(it.seq); sent++; }
    }
  };
  const mark = async (its, e) => {
    if (isNet(e) || isAuth(e)) throw e;
    for (const it of its) await db.outbox.update(it.seq, { err: String(e?.message || e) });
    failed += its.length;
  };
  const load = async (its) => {
    const pairs = [];
    for (const it of its) {
      const rec = await recOf(it.tbl, it.rec_id);
      if (rec) pairs.push([it, rec]); else await db.outbox.delete(it.seq);   // row gone on this device: nothing to send
    }
    return pairs;
  };
  // plain tables: up to CHUNK rows per request; a refused chunk is retried row by row so only the bad row is marked
  const upsertAll = async (tbl, its) => {
    let pairs = await load(its);
    if (tbl === 'pd_location') { const order = byDepth(pairs.map(([, r]) => r)); pairs = order.map((r) => pairs.find(([, x]) => x === r)); }
    for (let i = 0; i < pairs.length; i += CHUNK) {
      const part = pairs.slice(i, i + CHUNK);
      try {
        ok(await client.from(tbl).upsert(part.map(([, r]) => payload(tbl, r)), { onConflict: conflictOf(D.PK, tbl) }));
        await done(part);
      } catch (e) {
        if (isNet(e) || isAuth(e)) throw e;
        for (const p of part) {
          try { ok(await client.from(tbl).upsert([payload(tbl, p[1])], { onConflict: conflictOf(D.PK, tbl) })); await done([p]); }
          catch (e1) { await mark([p[0]], e1); }
        }
      }
    }
  };

  for (const tbl of MASTER_ORDER) if (byTbl.has(tbl)) await upsertAll(tbl, byTbl.get(tbl));

  // unit shifts with their segments
  const shiftIts = byTbl.get('ev_unit_shift') || [];
  const actPairs = await load(byTbl.get('ev_activity') || []);
  const ids = [...new Set([...shiftIts.map((it) => it.rec_id), ...actPairs.map(([, r]) => r.unit_shift_id)])];
  for (const id of ids) {
    const shift = await db.ev_unit_shift.get(id);
    const own = shiftIts.filter((it) => it.rec_id === id);
    const acts = actPairs.filter(([, r]) => r.unit_shift_id === id);
    if (!shift) { await mark(acts.map(([it]) => it), new Error('The unit shift of this time segment is missing on this device.')); continue; }
    try {
      ok(await client.rpc('pd_push_shift', { p_shift: payload('ev_unit_shift', shift), p_acts: acts.map(([, r]) => payload('ev_activity', r)) }));
      await done([...own.map((it) => [it, shift]), ...acts]);
    } catch (e) { await mark([...own, ...acts.map(([it]) => it)], e); }
  }

  for (const tbl of EVENT_ORDER) if (byTbl.has(tbl)) await upsertAll(tbl, byTbl.get(tbl));
  return { sent, failed };
}

// PostgREST returns at most 1000 rows per request: read in pages, in key order so no row is skipped between pages
async function fetchAll(make, keys) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    let q = make();
    for (const k of keys) q = q.order(k);
    const { data, error } = await q.range(i, i + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/**
 * Settings replace the local copy (rows still waiting to be sent are kept). Entries of the last PULL_DAYS days,
 * deleted ones included so a deletion on another device reaches this one, overwrite local rows that are not waiting.
 */
export async function pull(D, client, { days = PULL_DAYS, today = new Date() } = {}) {
  const db = D.db;
  const keysOf = (tbl) => [D.PK[tbl]].flat();
  const master = {};
  for (const tbl of MASTER_ORDER) master[tbl] = await fetchAll(() => client.from(tbl).select('*'), keysOf(tbl));
  const since = new Date(today.getTime() - days * 864e5).toISOString().slice(0, 10);
  const ev = {};
  for (const tbl of ['ev_unit_shift', ...EVENT_ORDER]) ev[tbl] = await fetchAll(() => client.from(tbl).select('*').gte('work_date', since), ['id']);
  ev.ev_activity = [];
  const shiftIds = ev.ev_unit_shift.map((s) => s.id);
  for (let i = 0; i < shiftIds.length; i += 100) {
    const part = shiftIds.slice(i, i + 100);
    ev.ev_activity.push(...await fetchAll(() => client.from('ev_activity').select('*').in('unit_shift_id', part), ['id']));
  }

  for (const tbl of MASTER_ORDER) await D.replaceMaster(tbl, master[tbl]);
  const waiting = new Set((await db.outbox.toArray()).map((o) => o.key));
  for (const [tbl, rows] of Object.entries(ev)) {
    const keep = rows.filter((r) => !waiting.has(`${tbl}:${r.id}`));
    if (keep.length) await db[tbl].bulkPut(keep);
  }
  return { master: MASTER_ORDER.reduce((n, t) => n + master[t].length, 0), entries: Object.values(ev).reduce((n, r) => n + r.length, 0) };
}

/** One full run: send, then pull. */
export async function syncOnce(D, client, opts) {
  const sent = await push(D, client);
  const got = await pull(D, client, opts);
  return { ...sent, ...got };
}

// Production: local database (IndexedDB via Dexie), one database per site, so one site's data never mixes with another's.
// Same offline pattern as Exploration (src/lib/core/db.js): a record and its outbox entry are saved in one transaction.
// Table names match the server schema (pd_* master data and settings, ev_* events), so the same names work on every site.
import Dexie from 'dexie';

export let db = null;

export const MASTER = ['pd_asset', 'pd_location', 'pd_activity_code', 'pd_list_item', 'pd_foreman', 'pd_operator', 'pd_fuel_tank',
  'pd_truck_factor', 'pd_setting', 'pd_spo', 'pd_spo_delay', 'pd_calendar', 'pd_plan', 'pd_stockpile_open'];
export const EVENTS = ['ev_unit_shift', 'ev_activity', 'ev_trip', 'ev_fuel_issue', 'ev_fuel_receipt', 'ev_fuel_dip', 'ev_stock_survey', 'ev_rain_gauge',
  'ev_sample', 'ev_assay', 'ev_hse_day', 'ev_hazard', 'ev_manpower', 'ev_work_progress'];
// primary key column(s) of each table, used for the outbox key
export const PK = {
  pd_asset: 'asset_code', pd_location: 'location_code', pd_activity_code: 'code', pd_list_item: ['list_key', 'code'], pd_foreman: 'id', pd_operator: 'id',
  pd_fuel_tank: 'tank_code', pd_truck_factor: ['truck_type', 'material_code', 'valid_from'], pd_setting: 'key', pd_spo: 'contractor_code',
  pd_spo_delay: ['contractor_code', 'delay_code'], pd_calendar: ['contractor_code', 'work_date'], pd_plan: ['contractor_code', 'work_date', 'kind', 'pit_code'],
  pd_stockpile_open: ['stockpile_code', 'grade_class'],
  ev_unit_shift: 'id', ev_activity: 'id', ev_trip: 'id', ev_fuel_issue: 'id', ev_fuel_receipt: 'id', ev_fuel_dip: 'id', ev_stock_survey: 'id', ev_rain_gauge: 'id',
  ev_sample: 'id', ev_assay: 'id', ev_hse_day: 'id', ev_hazard: 'id', ev_manpower: 'id', ev_work_progress: 'id',
};
export const pkOf = (tbl, rec) => { const k = PK[tbl]; return Array.isArray(k) ? k.map((x) => rec[x] ?? '').join('|') : rec[k]; };

export function openDb(site) {
  if (db) { try { db.close(); } catch { /* already closed */ } }
  db = new Dexie(`production_${site}`);
  db.version(1).stores({
    pd_asset: 'asset_code, asset_group, contractor_code',
    pd_location: 'location_code, kind, parent_code',
    pd_activity_code: 'code, category',
    pd_list_item: '[list_key+code], list_key',
    pd_foreman: 'id, contractor_code',
    pd_operator: 'id, contractor_code',
    pd_fuel_tank: 'tank_code',
    pd_truck_factor: '[truck_type+material_code+valid_from]',
    pd_setting: 'key',
    pd_spo: 'contractor_code',
    pd_spo_delay: '[contractor_code+delay_code]',
    pd_calendar: '[contractor_code+work_date], work_date',
    pd_plan: '[contractor_code+work_date+kind+pit_code], work_date',
    pd_stockpile_open: '[stockpile_code+grade_class]',
    ev_unit_shift: 'id, work_date, asset_code, status, updated_at',
    ev_activity: 'id, unit_shift_id, updated_at',
    ev_trip: 'id, work_date, truck_shift_id, updated_at',
    ev_fuel_issue: 'id, work_date, asset_code, updated_at',
    ev_fuel_receipt: 'id, work_date, updated_at',
    ev_fuel_dip: 'id, work_date, updated_at',
    ev_stock_survey: 'id, work_date, updated_at',
    outbox: '++seq, &key, tbl',
  });
  // v2: F05 weather (rain and slippery periods per pit and shift; rain gauge readings)
  db.version(2).stores({
    ev_weather: 'id, work_date, location_code, updated_at',
    ev_rain_gauge: 'id, work_date, updated_at',
  });
  // v3: rain and slippery now come from the F02 time log, so the separate period table is dropped
  db.version(3).stores({ ev_weather: null });
  // v4: F06 samples and assays, F08 HSE counts and hazards, F09 manpower and works progress
  db.version(4).stores({
    ev_sample: 'id, work_date, updated_at', ev_assay: 'id, work_date, sample_id, updated_at',
    ev_hse_day: 'id, work_date, updated_at', ev_hazard: 'id, work_date, updated_at',
    ev_manpower: 'id, work_date, updated_at', ev_work_progress: 'id, work_date, updated_at',
  });
  return db;
}

export const nowIso = () => new Date().toISOString();

/** Save one record and queue it for sending, atomically. Events carry a client id, so a retry never doubles a row. */
export async function saveRecord(tbl, rec) {
  rec.updated_at = nowIso();
  const key = `${tbl}:${pkOf(tbl, rec)}`;
  await db.transaction('rw', db[tbl], db.outbox, async () => {
    await db[tbl].put(rec);
    await db.outbox.where('key').equals(key).delete();
    await db.outbox.add({ key, tbl, rec_id: pkOf(tbl, rec) });
  });
  return rec;
}

/** Several records of different tables in one transaction (a unit shift together with its activity segments, say). */
export async function saveBatch(items) {
  const ts = nowIso();
  const tables = [...new Set(items.map((i) => i.tbl))].map((t) => db[t]);
  await db.transaction('rw', ...tables, db.outbox, async () => {
    for (const { tbl, rec } of items) {
      rec.updated_at = ts;
      const key = `${tbl}:${pkOf(tbl, rec)}`;
      await db[tbl].put(rec);
      await db.outbox.where('key').equals(key).delete();
      await db.outbox.add({ key, tbl, rec_id: pkOf(tbl, rec) });
    }
  });
  return items.length;
}

/** Master data pulled from the server replaces the local copy, except rows still waiting in the outbox. */
export async function replaceMaster(tbl, rows) {
  const waiting = new Set((await db.outbox.where('tbl').equals(tbl).toArray()).map((o) => o.key));
  await db.transaction('rw', db[tbl], async () => {
    const keep = (await db[tbl].toArray()).filter((r) => waiting.has(`${tbl}:${pkOf(tbl, r)}`));
    await db[tbl].clear();
    await db[tbl].bulkPut(rows.filter((r) => !waiting.has(`${tbl}:${pkOf(tbl, r)}`)));
    if (keep.length) await db[tbl].bulkPut(keep);
  });
}

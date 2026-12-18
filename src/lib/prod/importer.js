// Production Import Data: one workbook, one sheet per table. Pure functions (no browser APIs), so the rules are tested in node.
// Rows that pass are saved as drafts (entries) or active settings, queued for sending like a form save; the server checks
// them again at sync. Unit shifts, time logs, trips and fuel issues are linked to each other by record, so they are
// entered in the forms, not imported.
import { GRADE_CLASSES, LOCATION_KINDS, SAMPLE_TYPES, RISK_LEVELS, REPAIR_STATUS, HSE_COUNTS } from './defs.js';

// field: [column, type, required?, choices?]   types: text, code (trimmed, upper case), num (0 or more), pct (0 to 100),
// int (whole, 0 or more), date (YYYY-MM-DD, not in the future for entries), time (HH:MM), enum, bool
const W = ['work_date', 'date', true], SH = ['shift_code', 'code', true], RM = ['remark', 'text'];
export const SHEETS = [
  { name: 'Locations', tbl: 'pd_location', admin: true, fields: [['location_code', 'code', true], ['name', 'text', true], ['kind', 'enum', true, LOCATION_KINDS], ['parent_code', 'code']] },
  { name: 'Units', tbl: 'pd_asset', admin: true, fields: [['asset_code', 'code', true], ['asset_group', 'code', true], ['truck_type', 'code'], ['contractor_code', 'code'], ['has_hour_meter', 'bool']] },
  { name: 'Foremen', tbl: 'pd_foreman', admin: true, uuid: true, fields: [['full_name', 'text', true], ['contractor_code', 'code', true]] },
  { name: 'Operators', tbl: 'pd_operator', admin: true, uuid: true, fields: [['full_name', 'text', true], ['contractor_code', 'code']] },
  { name: 'Truck factors', tbl: 'pd_truck_factor', admin: true, fields: [['truck_type', 'code', true], ['material_code', 'text', true], ['factor', 'num', true], ['valid_from', 'date', true]] },
  { name: 'Fuel receipts', tbl: 'ev_fuel_receipt', at: 'received_at', fields: [W, ['tank_code', 'code', true], ['time', 'time', true], ['litres', 'num', true], ['delivery_note', 'text']] },
  { name: 'Tank dips', tbl: 'ev_fuel_dip', at: 'dip_at', fields: [W, ['tank_code', 'code', true], ['time', 'time', true], ['litres', 'num', true]] },
  { name: 'Rain gauge', tbl: 'ev_rain_gauge', at: 'read_at', fields: [W, SH, ['location_code', 'code', true], ['time', 'time', true], ['rainfall_mm', 'num', true], RM] },
  { name: 'Stockpile surveys', tbl: 'ev_stock_survey', fields: [W, ['stockpile_code', 'code', true], ['grade_class', 'enum', true, GRADE_CLASSES], ['survey_t', 'num', true]] },
  { name: 'Samples', tbl: 'ev_sample', fields: [W, SH, ['sample_no', 'code', true], ['sample_type', 'enum', true, SAMPLE_TYPES.map((t) => t.code)], ['location_code', 'code', true], ['material_code', 'text'], ['grade_class', 'enum', false, GRADE_CLASSES], ['increments', 'int', true], RM] },
  { name: 'Lab results', tbl: 'ev_assay', fields: [['sample_no', 'code', true], W, ['moisture_pct', 'pct'], ['ni_pct', 'pct'], ['fe_pct', 'pct'], ['co_pct', 'pct'], ['mgo_pct', 'pct'], ['sio2_pct', 'pct'], RM] },
  { name: 'HSE counts', tbl: 'ev_hse_day', fields: [W, SH, ...HSE_COUNTS.map((c) => [c.k, 'int']), RM] },
  { name: 'Hazards', tbl: 'ev_hazard', fields: [W, SH, ['location_code', 'code', true], ['asset_code', 'code'], ['category', 'code', true], ['risk_level', 'enum', true, RISK_LEVELS.map((x) => x.code)], ['description', 'text', true], ['action', 'text', true], ['owner', 'text', true], ['due_date', 'date', true], ['repair_status', 'enum', false, REPAIR_STATUS.map((x) => x.code)], RM] },
  { name: 'Manpower', tbl: 'ev_manpower', fields: [W, SH, ['contractor_code', 'code', true], ['role_code', 'code', true], ['headcount', 'int', true], ['joiners', 'int'], ['leavers', 'int'], RM] },
  { name: 'Works progress', tbl: 'ev_work_progress', fields: [W, ['location_code', 'code', true], ['work_item', 'text', true], ['category', 'code', true], ['qty', 'num'], ['uom', 'text'], ['progress_pct', 'pct', true], RM] },
];

const pad = (n) => String(n).padStart(2, '0');
const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** One cell to the stored value. Returns { v } or { err }. Empty cells give v = null. */
export function cellValue(type, raw, choices) {
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return { v: null };
  const s = typeof raw === 'string' ? raw.trim() : raw;
  switch (type) {
    case 'text': return { v: String(s) };
    case 'code': return { v: String(s).toUpperCase() };
    case 'num': case 'pct': case 'int': {
      const n = typeof s === 'number' ? s : Number(String(s).replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) return { err: 'must be a number, 0 or more' };
      if (type === 'pct' && n > 100) return { err: 'must be between 0 and 100' };
      if (type === 'int' && !Number.isInteger(n)) return { err: 'must be a whole number' };
      return { v: n };
    }
    case 'date': {
      if (s instanceof Date) return { v: ymdOf(s) };
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
      if (!m || isNaN(Date.parse(`${m[0]}T00:00:00`))) return { err: 'must be a date (YYYY-MM-DD)' };
      return { v: m[0] };
    }
    case 'time': {
      if (s instanceof Date) return { v: `${pad(s.getHours())}:${pad(s.getMinutes())}` };
      const m = /^(\d{1,2}):(\d{2})/.exec(String(s));
      if (!m || +m[1] > 23 || +m[2] > 59) return { err: 'must be a time (HH:MM)' };
      return { v: `${pad(+m[1])}:${m[2]}` };
    }
    case 'enum': {
      const hit = choices.find((c) => String(c).toLowerCase() === String(s).toLowerCase());
      return hit ? { v: hit } : { err: `must be one of ${choices.join(', ')}` };
    }
    case 'bool': {
      const t = String(s).toLowerCase();
      if (['yes', 'ya', 'y', 'true', '1'].includes(t) || s === true || s === 1) return { v: true };
      if (['no', 'tidak', 'n', 'false', '0'].includes(t) || s === false || s === 0) return { v: false };
      return { err: 'must be yes or no' };
    }
    default: return { v: s };
  }
}

/**
 * Check every sheet of a workbook. book = { [sheet name]: rows as objects keyed by the header }.
 * ctx = { today: 'YYYY-MM-DD', isAdmin, samples: local ev_sample rows (to find a lab result's sample), now: ISO time }.
 * Returns [{ name, tbl, ok: [rec], bad: [{ row, why }] }] for the sheets present; row = the Excel row number.
 */
export function parseBook(book, ctx) {
  const out = [];
  const sampleId = new Map((ctx.samples || []).filter((s) => !s.is_deleted).map((s) => [String(s.sample_no).toUpperCase(), s.id]));
  for (const sp of SHEETS) {
    const rows = book[sp.name];
    if (!rows) continue;
    const res = { name: sp.name, tbl: sp.tbl, ok: [], bad: [] };
    out.push(res);
    if (sp.admin && !ctx.isAdmin) { if (rows.length) res.bad.push({ row: 0, why: 'only a site admin can import settings' }); continue; }
    rows.forEach((raw, i) => {
      if (Object.values(raw).every((v) => v == null || String(v).trim() === '')) return;   // blank line
      const why = [], rec = {};
      for (const [col, type, req, choices] of sp.fields) {
        const { v, err } = cellValue(type, raw[col], choices);
        if (err) why.push(`${col} ${err}`);
        else if (v == null && req) why.push(`${col} is required`);
        else rec[col] = v;
      }
      if (!why.length && rec.work_date && rec.work_date > ctx.today) why.push('work_date is in the future');
      if (!why.length && sp.tbl === 'ev_hazard' && rec.due_date < rec.work_date) why.push('due_date is before work_date');
      if (!why.length && sp.tbl === 'pd_truck_factor' && !(rec.factor > 0)) why.push('factor must be above 0');
      if (!why.length && sp.tbl === 'ev_assay') {
        rec.sample_id = sampleId.get(rec.sample_no);
        if (!rec.sample_id) why.push(`sample ${rec.sample_no} is not on this device or in this file`);
        if (rec.ni_pct == null && rec.fe_pct == null && rec.moisture_pct == null) why.push('enter at least ni_pct, fe_pct or moisture_pct');
        delete rec.sample_no;
      }
      if (why.length) { res.bad.push({ row: i + 2, why: why.join('; ') }); return; }
      if (sp.at) { rec[sp.at] = new Date(`${rec.work_date}T${rec.time}:00`).toISOString(); delete rec.time; }
      if (sp.admin) {
        if (sp.uuid) rec.id = crypto.randomUUID();
        if (sp.tbl !== 'pd_truck_factor') rec.is_active = true;
        if (sp.tbl === 'pd_asset' && rec.has_hour_meter == null) rec.has_hour_meter = true;
      } else {
        Object.assign(rec, { id: crypto.randomUUID(), client_id: crypto.randomUUID(), status: 'draft', is_deleted: false, created_at: ctx.now, device_time: ctx.now });
        if (sp.tbl === 'ev_sample') sampleId.set(rec.sample_no, rec.id);
        if (sp.tbl === 'ev_hazard') rec.repair_status ??= 'open';
        if (sp.tbl === 'ev_manpower') { rec.joiners ??= 0; rec.leavers ??= 0; }
        if (sp.tbl === 'ev_hse_day') for (const c of HSE_COUNTS) rec[c.k] ??= 0;
      }
      res.ok.push(rec);
    });
  }
  return out;
}

/** Template: one sheet per table with its column names, and a Read me sheet. Input for buildXlsx. */
export function templateSheets() {
  const readme = { name: 'Read me', header: ['sheet', 'columns (* = required)'], rows: SHEETS.map((s) => [s.name, s.fields.map(([c, t, r, ch]) => `${c}${r ? '*' : ''} (${t === 'enum' ? ch.join('/') : t})`).join(', ')]) };
  return [readme, ...SHEETS.map((s) => ({ name: s.name, header: s.fields.map(([c]) => c), rows: [] }))];
}

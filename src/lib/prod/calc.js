// Production engine: pure functions, no browser APIs, no site names.
// The same maths runs in the forms (live figures), in the tests and, later, in the server function that freezes a day.
// Units: ore in wet tonnes, overburden in BCM, time in hours. Every site uses this file unchanged.
//
// Time categories of an activity code:  E effective   D delay (available, not producing)   B breakdown   X not scheduled
//   S  = shift hours - X
//   PA = (S - B) / S        MA = E / (E + B)        UA = E / (E + D)        EU = E / (E + D + B)
// Group figures use SUMMED hours, never an average of unit percentages.

export const CATEGORIES = ['E', 'D', 'B', 'X'];
export const HOUR_METER_TOLERANCE = 0.1;     // fraction; the site setting hm_tolerance_pct overrides it
export const COVERAGE_TOLERANCE = 0.05;      // unlogged time above 5 percent of the shift is flagged
export const SURVEY_TOLERANCE = 0.05;        // survey against book above 5 percent is flagged

const MS_H = 3600000;
export const ms = (t) => (typeof t === 'number' ? t : Date.parse(t));
export const hoursBetween = (a, b) => (ms(b) - ms(a)) / MS_H;
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
const r3 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
export const pct = (num, den) => (den > 0 ? r1((100 * num) / den) : null);

// ---- hours of one unit shift -------------------------------------------------------------

/** codes: array or Map of activity codes { code, category, engine_on, produces, delay_code }. */
export const codeMap = (codes) => (codes instanceof Map ? codes : new Map((codes || []).map((c) => [c.code, c])));

/** Hours by category for one unit shift. Deleted segments are ignored. Unknown codes count as unlogged and are reported. */
export function unitShiftHours(shift, segments, codes) {
  const cm = codeMap(codes);
  const out = { shift_h: hoursBetween(shift.shift_start, shift.shift_end), e_h: 0, d_h: 0, b_h: 0, x_h: 0, engine_h: 0, unknown: [] };
  for (const s of segments || []) {
    if (s.is_deleted) continue;
    const c = cm.get(s.activity_code);
    const h = hoursBetween(s.start_at, s.end_at);
    if (!c) { out.unknown.push(s.activity_code); continue; }
    out[`${c.category.toLowerCase()}_h`] += h;
    if (c.engine_on) out.engine_h += h;
  }
  out.logged_h = out.e_h + out.d_h + out.b_h + out.x_h;
  out.unlogged_h = out.shift_h - out.logged_h;
  out.hm_delta = shift.hm_start != null && shift.hm_end != null ? shift.hm_end - shift.hm_start : null;
  return out;
}

/** PA, MA, UA, EU from hours (one unit shift, or sums of many). */
export function availability({ shift_h, x_h = 0, e_h, d_h, b_h }) {
  const s = shift_h - x_h;
  return { s_h: s, pa: pct(s - b_h, s), ma: pct(e_h, e_h + b_h), ua: pct(e_h, e_h + d_h), eu: pct(e_h, e_h + d_h + b_h) };
}

/** Group figure over many unit-shift rows: sum the hours first, then apply the formulas. */
export function groupAvailability(rows) {
  const t = rows.reduce((a, r) => ({ shift_h: a.shift_h + r.shift_h, x_h: a.x_h + r.x_h, e_h: a.e_h + r.e_h, d_h: a.d_h + r.d_h, b_h: a.b_h + r.b_h, n: a.n + 1 }),
    { shift_h: 0, x_h: 0, e_h: 0, d_h: 0, b_h: 0, n: 0 });
  return { ...t, ...availability(t), ewh_per_unit_shift: t.n ? r2(t.e_h / t.n) : null };
}

// ---- checks on time ----------------------------------------------------------------------

/** Segments of one unit shift that overlap each other, or fall outside the shift window. */
export function segmentProblems(shift, segments) {
  const live = (segments || []).filter((s) => !s.is_deleted).map((s) => ({ ...s, a: ms(s.start_at), b: ms(s.end_at) })).sort((x, y) => x.a - y.a);
  const a0 = ms(shift.shift_start), b0 = ms(shift.shift_end);
  const out = [];
  for (let i = 0; i < live.length; i++) {
    const s = live[i];
    if (!(s.b > s.a)) out.push({ kind: 'order', id: s.id });
    if (s.a < a0 || s.b > b0) out.push({ kind: 'outside', id: s.id });
    if (i > 0 && s.a < live[i - 1].b) out.push({ kind: 'overlap', id: s.id, with: live[i - 1].id });
  }
  return out;
}

/** The earliest free start for the next segment: end of the last one, else the shift start. */
export function nextStart(shift, segments) {
  const ends = (segments || []).filter((s) => !s.is_deleted).map((s) => ms(s.end_at));
  return new Date(ends.length ? Math.max(...ends) : ms(shift.shift_start)).toISOString();
}

export function checkCoverage(h, tol = COVERAGE_TOLERANCE) {
  return { unlogged_h: r2(h.unlogged_h), flag: Math.abs(h.unlogged_h) > tol * h.shift_h ? 'WARN' : 'OK' };
}

export function checkHourMeter(h, tol = HOUR_METER_TOLERANCE) {
  if (h.hm_delta == null) return { flag: 'NO METER', diff_pct: null };
  const diff = r1((100 * (h.hm_delta - h.engine_h)) / (h.engine_h || NaN));
  if (h.engine_h === 0 && h.hm_delta > 0.2) return { flag: 'WARN', diff_pct: null };
  return { flag: Math.abs(h.hm_delta - h.engine_h) > tol * Math.max(h.engine_h, 0.1) ? 'WARN' : 'OK', diff_pct: Number.isFinite(diff) ? diff : null };
}

// ---- trips and production ----------------------------------------------------------------

/** Factor valid on a date: the row with the latest valid_from that is not after the date. null when none. */
export function factorFor(factors, truckType, material, date) {
  const rows = (factors || []).filter((f) => f.truck_type === truckType && f.material_code === material && f.valid_from <= date).sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1));
  return rows.length ? Number(rows[0].factor) : null;
}
export const tripQty = (trips, factor) => (factor == null ? null : r3(trips * factor));

/** Production per day, pit, material and class from trip rows (qty = trips x factor_used). */
export function productionDay(trips, pitOf = () => '') {
  const m = new Map();
  for (const t of trips) {
    if (t.is_deleted) continue;
    const k = [t.work_date, t.contractor_code, pitOf(t.source_location) || '', t.material_code, t.grade_class || ''].join('|');
    const r = m.get(k) || { work_date: t.work_date, contractor_code: t.contractor_code, pit_code: pitOf(t.source_location) || '', material_code: t.material_code, grade_class: t.grade_class || '', trips: 0, qty: 0, qty_dry: 0, dry_known: false };
    r.trips += t.trips; r.qty = r3(r.qty + (t.qty ?? tripQty(t.trips, t.factor_used) ?? 0));
    if (t.moisture_pct != null) { r.qty_dry = r3(r.qty_dry + (t.qty ?? 0) * (1 - t.moisture_pct / 100)); r.dry_known = true; }
    m.set(k, r);
  }
  return [...m.values()].map((r) => ({ ...r, qty_dry: r.dry_known ? r.qty_dry : null }));
}

/** Trip against the truck's own log: hauling hours must exist, and no trip window may sit inside a breakdown segment. */
export function checkTripVsLog(trip, segments, codes) {
  const cm = codeMap(codes);
  let haul = 0, bd = 0;
  const w = trip.first_at && trip.last_at ? [ms(trip.first_at), ms(trip.last_at)] : null;
  for (const s of segments || []) {
    if (s.is_deleted) continue;
    const c = cm.get(s.activity_code);
    if (!c) continue;
    if (c.produces === 'haul') haul += hoursBetween(s.start_at, s.end_at);
    if (c.category === 'B' && w && ms(s.start_at) <= w[1] && ms(s.end_at) >= w[0]) bd++;
  }
  return { logged_haul_h: r2(haul), breakdown_overlaps: bd, flag: haul === 0 || bd > 0 ? 'WARN' : 'OK' };
}

// ---- stockpile ---------------------------------------------------------------------------

/** Book closing balance per stockpile and class, day by day: opening + in - out. movements = trip rows with grade_class. */
export function stockBook(openings, trips, isStockpile) {
  const key = (s, c) => `${s}|${c}`;
  const days = new Map();
  for (const t of trips) {
    if (t.is_deleted || !t.grade_class) continue;
    const q = t.qty ?? tripQty(t.trips, t.factor_used) ?? 0;
    if (isStockpile(t.dest_location)) { const k = key(t.dest_location, t.grade_class) + '|' + t.work_date; days.set(k, { ...(days.get(k) || { in_t: 0, out_t: 0 }), in_t: (days.get(k)?.in_t || 0) + q, out_t: days.get(k)?.out_t || 0 }); }
    if (isStockpile(t.source_location)) { const k = key(t.source_location, t.grade_class) + '|' + t.work_date; days.set(k, { in_t: days.get(k)?.in_t || 0, out_t: (days.get(k)?.out_t || 0) + q }); }
  }
  const open = new Map((openings || []).map((o) => [key(o.stockpile_code, o.grade_class), o]));
  const rows = [...days.entries()].map(([k, v]) => { const [s, c, d] = k.split('|'); return { stockpile_code: s, grade_class: c, work_date: d, in_t: r3(v.in_t), out_t: r3(v.out_t) }; })
    .filter((r) => { const o = open.get(key(r.stockpile_code, r.grade_class)); return !o || r.work_date > o.as_of_date; })
    .sort((a, b) => (a.work_date < b.work_date ? -1 : 1));
  const run = new Map();
  return rows.map((r) => {
    const k = key(r.stockpile_code, r.grade_class);
    const bal = (run.has(k) ? run.get(k) : open.get(k)?.tonnes || 0) + r.in_t - r.out_t;
    run.set(k, bal);
    return { ...r, book_closing_t: r3(bal) };
  });
}

/** Survey against the last book figure on or before the survey date. */
export function checkSurvey(survey, book, tol = SURVEY_TOLERANCE, opening) {
  const prior = book.filter((b) => b.stockpile_code === survey.stockpile_code && b.grade_class === survey.grade_class && b.work_date <= survey.work_date).sort((a, b) => (a.work_date < b.work_date ? 1 : -1))[0];
  const base = prior ? prior.book_closing_t : opening && opening.as_of_date <= survey.work_date ? opening.tonnes : null;
  if (base == null) return { book_closing_t: null, diff_pct: null, flag: 'NO BOOK' };
  return { book_closing_t: base, diff_pct: base > 0 ? r1((100 * (survey.survey_t - base)) / base) : null, flag: base > 0 && Math.abs(survey.survey_t - base) / base > tol ? 'WARN' : 'OK' };
}

// ---- fuel --------------------------------------------------------------------------------

export const litresPerEngineHour = (litres, engine_h) => (engine_h > 0 ? r1(litres / engine_h) : null);

/** Tank book = last dip + receipts - issues after the dip. */
export function tankBook(dip, receipts, issues) {
  const t = ms(dip.dip_at);
  const rec = receipts.filter((r) => !r.is_deleted && ms(r.received_at) > t).reduce((a, r) => a + r.litres, 0);
  const iss = issues.filter((r) => !r.is_deleted && ms(r.issued_at) > t).reduce((a, r) => a + r.litres, 0);
  return { dip_l: dip.litres, received_l: rec, issued_l: iss, book_l: dip.litres + rec - iss };
}

/** Tank book at a moment: the last dip before `at` plus receipts minus issues between that dip and `at` (K10).
 *  Returns null when the tank has no earlier dip. `skipId` leaves out the row being edited. */
export function tankBookAt(tank, at, dips, receipts, issues, skipId) {
  const t = ms(at), mine = (r) => r.tank_code === tank && !r.is_deleted && (skipId == null || r.id !== skipId);
  const dip = dips.filter((d) => mine(d) && ms(d.dip_at) < t).sort((a, b) => ms(b.dip_at) - ms(a.dip_at))[0];
  if (!dip) return null;
  const before = (k) => (r) => ms(r[k]) <= t;
  return tankBook(dip, receipts.filter(mine).filter(before('received_at')), issues.filter(mine).filter(before('issued_at')));
}

/** Dip against book (K10). tolPct from the site setting fuel_tank_tolerance_pct. */
export function checkDip(measured_l, book, tolPct) {
  if (!book) return { diff_l: null, diff_pct: null, flag: 'OK' };
  const diff = measured_l - book.book_l;
  const pctv = book.book_l > 0 ? r1((100 * diff) / book.book_l) : null;
  return { diff_l: r1(diff), diff_pct: pctv, flag: Math.abs(diff) > (tolPct / 100) * Math.max(book.book_l, 1) ? 'WARN' : 'OK' };
}

/** Fuel ratio (FR) per contractor, day and material: litres of fuel per BCM of overburden or per tonne of ore.
 *  Common practice in Indonesian nickel laterite: FR = fuel used / material moved, overburden in L/BCM, ore in L/t.
 *  Each issue's litres go to the materials its unit moved that day, by trip share (truck or loader of the trip).
 *  A unit with no trips (dozer, grader, water truck) is spread by the contractor's trip share for the day.
 *  Litres of a contractor day with no trips at all are returned with material_code '' and fr null. */
export function fuelRatio(issues, trips, shifts) {
  const assetOf = new Map((shifts || []).map((s) => [s.id, s.asset_code]));
  const days = new Map();
  const day = (d, c) => { const k = `${d}|${c}`; if (!days.has(k)) days.set(k, { work_date: d, contractor_code: c, qty: {}, mat: {}, unit: new Map(), litres: {}, loose: 0 }); return days.get(k); };
  const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
  for (const t of trips || []) {
    if (t.is_deleted) continue;
    const g = day(t.work_date, t.contractor_code);
    add(g.qty, t.material_code, t.qty ?? tripQty(t.trips, t.factor_used) ?? 0);
    add(g.mat, t.material_code, t.trips);
    for (const id of [t.truck_shift_id, t.loader_shift_id]) {
      const a = assetOf.get(id); if (!a) continue;
      if (!g.unit.has(a)) g.unit.set(a, {});
      add(g.unit.get(a), t.material_code, t.trips);
    }
  }
  for (const f of issues || []) {
    if (f.is_deleted) continue;
    const g = day(f.work_date, f.contractor_code);
    const share = g.unit.get(f.asset_code) || g.mat;
    const n = Object.values(share).reduce((a, v) => a + v, 0);
    if (!n) { g.loose += f.litres; continue; }
    for (const [m, v] of Object.entries(share)) add(g.litres, m, (f.litres * v) / n);
  }
  const out = [];
  for (const g of days.values()) {
    for (const m of Object.keys(g.qty)) {
      const l = g.litres[m] || 0, q = g.qty[m];
      out.push({ work_date: g.work_date, contractor_code: g.contractor_code, material_code: m, litres: r1(l), qty: r3(q), unit: m === 'overburden' ? 'L/BCM' : 'L/t', fr: q > 0 && l > 0 ? r2(l / q) : null });
    }
    if (g.loose) out.push({ work_date: g.work_date, contractor_code: g.contractor_code, material_code: '', litres: r1(g.loose), qty: 0, unit: '', fr: null });
  }
  return out;
}

// ---- weather (F05: hours from the F02 time log) -----------------------------------------------------------------------

/** Merge [start, end] periods (ms) so overlapping ones are counted once. */
function mergePeriods(ps) {
  const out = [];
  for (const [a, b] of [...ps].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

/** Rain and slippery hours per pit (overlaps counted once, so five units waiting out the same rain give one rain period). */
export function weatherHours(events) {
  const g = new Map();
  for (const e of events || []) {
    if (e.is_deleted) continue;
    const k = `${e.location_code}|${e.kind}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push([ms(e.start_at), ms(e.end_at)]);
  }
  const out = {};
  for (const [k, ps] of g) {
    const [pit, kind] = k.split('|');
    out[pit] = out[pit] || { rain_h: 0, slippery_h: 0, units: 0 };
    out[pit][`${kind}_h`] = r2(mergePeriods(ps).reduce((a, [x, y]) => a + (y - x) / MS_H, 0));
  }
  for (const pit of Object.keys(out)) out[pit].units = new Set((events || []).filter((e) => !e.is_deleted && e.location_code === pit && e.asset_code).map((e) => e.asset_code)).size;
  return out;
}

/** Rain and slippery periods taken from F02: every time-log segment whose code is the rain or slippery delay.
 *  segments carry asset_code; pitOf(location_code) gives the pit ('' when the segment has no location). */
export function weatherFromLog(segments, codes, pitOf = () => '') {
  const cm = codeMap(codes), out = [];
  for (const s of segments || []) {
    if (s.is_deleted) continue;
    const kind = cm.get(s.activity_code)?.delay_code;
    if (kind === 'rain' || kind === 'slippery') out.push({ location_code: pitOf(s.location_code), kind, start_at: s.start_at, end_at: s.end_at, asset_code: s.asset_code });
  }
  return out;
}

// ---- plan side (calendar and SPO) --------------------------------------------------------

/** MOHH, planned breakdown, planned delay and planned EWH for one contractor day.
 *  spo = { shifts_per_day, hours_per_shift, breakdown_hours, slippery_factor, delays: { code: minutes } }
 *  cal = { day_off, rain_hour, survey_gc_hour, break_fasting_hour, others_hour, dow }   (dow 5 = Friday)
 *  Same rule as the Excel calendar: EWH plan does NOT subtract "others"; total delay plan does. */
export function planDay(spo, cal) {
  if (!spo || cal.day_off) return { mohh: 0, ewh_plan: 0, total_delay_plan: 0, breakdown_hours: 0 };
  const mohh = spo.shifts_per_day * spo.hours_per_shift;
  const slippery = cal.rain_hour * (spo.slippery_factor || 0);
  const skip = new Set(['survey_gc', 'break_fasting', 'others', 'friday_pray']);
  const spoDelay = Object.entries(spo.delays || {}).filter(([k]) => !skip.has(k)).reduce((a, [, m]) => a + m, 0) / 60 * spo.shifts_per_day;
  const friday = cal.dow === 5 ? (spo.delays?.friday_pray || 0) / 60 : 0;
  const ewh = mohh - spo.breakdown_hours - cal.rain_hour - slippery - spoDelay - friday - cal.survey_gc_hour - cal.break_fasting_hour;
  const delay = cal.rain_hour + slippery + spoDelay + friday + cal.survey_gc_hour + cal.break_fasting_hour + cal.others_hour;
  return { mohh, ewh_plan: r2(ewh), total_delay_plan: r2(delay), breakdown_hours: spo.breakdown_hours };
}

// ---- F06 samples and assays --------------------------------------------------------------

/** Warnings on one assay (Warn level, from the CDSM rules): Ni above 4 percent, moisture outside 15 to 50 percent wet basis. */
export function assayWarnings(a) {
  const w = [];
  if (a.ni_pct != null && a.ni_pct > 4) w.push('ni_high');
  if (a.moisture_pct != null && (a.moisture_pct < 15 || a.moisture_pct > 50)) w.push('moisture_range');
  return w;
}

/** Samples still without an assay (waiting assay, WA), oldest first, with the days they have waited up to `today` (YYYY-MM-DD). */
export function waitingAssay(samples, assays, today, limitDays = 3) {
  const done = new Set((assays || []).filter((a) => !a.is_deleted).map((a) => a.sample_id));
  return (samples || []).filter((s) => !s.is_deleted && !done.has(s.id))
    .map((s) => { const days = Math.round((Date.parse(today) - Date.parse(s.work_date)) / 864e5); return { ...s, days, late: days > limitDays }; })
    .sort((a, b) => b.days - a.days);
}

// ---- F07 survey state per stockpile and class --------------------------------------------

/** Per stockpile and class: book balance now, the last survey against the book of its date, and the tonnes moved in since
 *  that survey (waiting survey, WS). book = stockBook(...) rows; openings = pd_stockpile_open rows. */
export function surveyState(book, surveys, openings, tol = SURVEY_TOLERANCE) {
  const key = (s, c) => `${s}|${c}`;
  const out = new Map();
  const touch = (s, c) => { const k = key(s, c); if (!out.has(k)) out.set(k, { stockpile_code: s, grade_class: c, book_t: null, last_survey: null, ws_t: 0 }); return out.get(k); };
  for (const o of openings || []) touch(o.stockpile_code, o.grade_class).book_t = o.tonnes;
  for (const b of book || []) touch(b.stockpile_code, b.grade_class).book_t = b.book_closing_t;   // book rows are in date order
  for (const s of (surveys || []).filter((x) => !x.is_deleted)) {
    const r = touch(s.stockpile_code, s.grade_class);
    if (!r.last_survey || s.work_date > r.last_survey.work_date) {
      const op = (openings || []).find((o) => o.stockpile_code === s.stockpile_code && o.grade_class === s.grade_class);
      r.last_survey = { ...s, ...checkSurvey(s, book || [], tol, op) };
    }
  }
  for (const r of out.values()) {
    const since = r.last_survey?.work_date ?? '';
    r.ws_t = r3((book || []).filter((b) => b.stockpile_code === r.stockpile_code && b.grade_class === r.grade_class && b.work_date > since).reduce((a, b) => a + b.in_t, 0));
  }
  return [...out.values()].sort((a, b) => key(a.stockpile_code, a.grade_class).localeCompare(key(b.stockpile_code, b.grade_class)));
}

// ---- F10 daily foreman report: submit the drafts of a date and shift ---------------------

/** Tables with a shift_code are taken for the chosen shift; the others (receipts, dips, surveys, assays, works) by date only. */
export const DAY_TABLES = ['ev_unit_shift', 'ev_trip', 'ev_fuel_issue', 'ev_fuel_receipt', 'ev_fuel_dip', 'ev_rain_gauge', 'ev_stock_survey',
  'ev_sample', 'ev_assay', 'ev_hse_day', 'ev_hazard', 'ev_manpower', 'ev_work_progress'];

/**
 * Draft rows of one date and shift that the foreman can submit, and the ones that cannot go yet.
 * data = { [table]: rows }; assets = pd_asset rows. A unit shift of a unit with an hour meter needs both readings (K4),
 * the same rule the server checks, so it is held back here with a reason instead of being refused at sync.
 * Returns { ready: [{ tbl, rec }], held: [{ tbl, rec, why }] }.
 */
export function dayDrafts(data, date, shift, assets) {
  const meter = new Map((assets || []).map((a) => [a.asset_code, a.has_hour_meter !== false]));
  const ready = [], held = [];
  for (const tbl of DAY_TABLES) {
    for (const r of data[tbl] || []) {
      if (r.is_deleted || r.status !== 'draft' || r.work_date !== date) continue;
      if (r.shift_code !== undefined && r.shift_code !== shift) continue;
      if (tbl === 'ev_unit_shift' && meter.get(r.asset_code) !== false && (r.hm_start == null || r.hm_end == null)) held.push({ tbl, rec: r, why: 'hour_meter' });
      else ready.push({ tbl, rec: r });
    }
  }
  return { ready, held };
}

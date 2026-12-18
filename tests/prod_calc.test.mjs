// Unit tests for the production engine (src/lib/prod/calc.js). Run: node tests/prod_calc.test.mjs
import assert from 'node:assert/strict';
import * as C from '../src/lib/prod/calc.js';

const codes = [
  { code: 'HAUL', category: 'E', engine_on: true, produces: 'haul' },
  { code: 'RAIN', category: 'D', engine_on: false, delay_code: 'rain' },
  { code: 'BD', category: 'B', engine_on: false },
  { code: 'OFF', category: 'X', engine_on: false },
];
const T = (h) => new Date(Date.UTC(2026, 11, 16) + h * 3600000).toISOString();
const shift = (a, b, hm = {}) => ({ shift_start: T(a), shift_end: T(b), ...hm });
const seg = (id, code, a, b) => ({ id, activity_code: code, start_at: T(a), end_at: T(b) });

// Worked example from the design: DT-01 E9 D3 B0, DT-02 E4 D0 B8 (12 h shifts)
const dt1 = C.unitShiftHours(shift(6, 18), [seg('a', 'HAUL', 6, 15), seg('b', 'RAIN', 15, 18)], codes);
const dt2 = C.unitShiftHours(shift(6, 18), [seg('c', 'HAUL', 6, 10), seg('d', 'BD', 10, 18)], codes);
assert.deepEqual([dt1.e_h, dt1.d_h, dt1.b_h], [9, 3, 0]);
assert.deepEqual([dt2.e_h, dt2.d_h, dt2.b_h], [4, 0, 8]);
const a1 = C.availability(dt1), a2 = C.availability(dt2);
assert.deepEqual([a1.pa, a1.ma, a1.ua, a1.eu], [100, 100, 75, 75]);
assert.deepEqual([a2.pa, a2.ma, a2.ua, a2.eu], [33.3, 33.3, 100, 33.3]);
const g = C.groupAvailability([dt1, dt2]);
assert.deepEqual([g.pa, g.ma, g.ua, g.eu], [66.7, 61.9, 81.3, 54.2], 'group uses summed hours');
assert.notEqual(g.ua, 87.5, 'never the average of unit UA');
assert.equal(g.ewh_per_unit_shift, 6.5);

// not scheduled time leaves the scheduled base
const off = C.unitShiftHours(shift(6, 18), [seg('a', 'HAUL', 6, 12), seg('b', 'OFF', 12, 18)], codes);
assert.equal(C.availability(off).pa, 100);
assert.equal(C.availability(off).s_h, 6);

// empty shift never divides by zero
assert.deepEqual([C.availability({ shift_h: 0, x_h: 0, e_h: 0, d_h: 0, b_h: 0 }).pa], [null]);

// unknown codes are reported, not silently counted
assert.deepEqual(C.unitShiftHours(shift(6, 18), [seg('a', 'NOPE', 6, 7)], codes).unknown, ['NOPE']);
// deleted segment ignored
assert.equal(C.unitShiftHours(shift(6, 18), [{ ...seg('a', 'HAUL', 6, 9), is_deleted: true }], codes).e_h, 0);

// segment problems
const sh = shift(6, 18);
assert.deepEqual(C.segmentProblems(sh, [seg('a', 'HAUL', 6, 10), seg('b', 'RAIN', 9, 12)]).map((p) => p.kind), ['overlap']);
assert.deepEqual(C.segmentProblems(sh, [seg('a', 'HAUL', 5, 8)]).map((p) => p.kind), ['outside']);
assert.deepEqual(C.segmentProblems(sh, [seg('a', 'HAUL', 6, 10), seg('b', 'RAIN', 10, 12)]), [], 'touching segments are fine');
assert.equal(C.nextStart(sh, [seg('a', 'HAUL', 6, 10)]), T(10));
assert.equal(C.nextStart(sh, []), T(6));

// coverage flag at 5 percent of the shift
assert.equal(C.checkCoverage(C.unitShiftHours(sh, [seg('a', 'HAUL', 6, 17)], codes)).flag, 'WARN', '1 h of 12 is 8.3 percent unlogged');
assert.equal(C.checkCoverage(C.unitShiftHours(sh, [seg('a', 'HAUL', 6, 17), seg('b', 'RAIN', 17, 17.5)], codes)).flag, 'OK', '0.5 h of 12 is 4.2 percent, inside the 5 percent limit');
assert.equal(C.checkCoverage(C.unitShiftHours(sh, [seg('a', 'HAUL', 6, 18)], codes)).flag, 'OK');

// hour meter against logged engine hours (tolerance 10 percent)
const hmOk = C.unitShiftHours(shift(6, 18, { hm_start: 100, hm_end: 109.5 }), [seg('a', 'HAUL', 6, 15), seg('b', 'RAIN', 15, 18)], codes);
assert.equal(C.checkHourMeter(hmOk).flag, 'OK');
const hmBad = C.unitShiftHours(shift(6, 18, { hm_start: 100, hm_end: 106 }), [seg('a', 'HAUL', 6, 15)], codes);
assert.equal(C.checkHourMeter(hmBad).flag, 'WARN');
assert.equal(C.checkHourMeter(dt1).flag, 'NO METER');
const hmIdle = C.unitShiftHours(shift(6, 18, { hm_start: 100, hm_end: 101 }), [seg('a', 'BD', 6, 18)], codes);
assert.equal(C.checkHourMeter(hmIdle).flag, 'WARN', 'meter ran but nothing logged with engine on');

// truck factor: latest valid_from not after the date; later factors never touch earlier dates
const factors = [
  { truck_type: 'HD', material_code: 'limonite', factor: 26, valid_from: '2026-01-01' },
  { truck_type: 'HD', material_code: 'limonite', factor: 28, valid_from: '2026-12-01' },
];
assert.equal(C.factorFor(factors, 'HD', 'limonite', '2026-11-30'), 26);
assert.equal(C.factorFor(factors, 'HD', 'limonite', '2026-12-16'), 28);
assert.equal(C.factorFor(factors, 'HD', 'limonite', '2025-12-31'), null);
assert.equal(C.factorFor(factors, 'HD', 'saprolite', '2026-12-16'), null);
assert.equal(C.tripQty(15, 28), 420);
assert.equal(C.tripQty(15, null), null);

// production per day, with pit from the source location
const trips = [
  { work_date: '2026-12-16', contractor_code: 'K1', source_location: 'BLK-1', dest_location: 'SP-1', material_code: 'limonite', grade_class: 'LGO', trips: 15, factor_used: 28, qty: 420 },
  { work_date: '2026-12-16', contractor_code: 'K1', source_location: 'BLK-1', dest_location: 'SP-1', material_code: 'limonite', grade_class: 'LGO', trips: 5, factor_used: 28, qty: 140, moisture_pct: 30 },
  { work_date: '2026-12-16', contractor_code: 'K1', source_location: 'BLK-1', dest_location: 'DUMP', material_code: 'overburden', trips: 10, factor_used: 11, qty: 110 },
  { work_date: '2026-12-16', contractor_code: 'K1', source_location: 'BLK-1', dest_location: 'SP-1', material_code: 'limonite', grade_class: 'LGO', trips: 9, factor_used: 28, qty: 252, is_deleted: true },
];
const prod = C.productionDay(trips, (loc) => (loc === 'BLK-1' ? 'PIT-A' : ''));
const lgo = prod.find((r) => r.grade_class === 'LGO'), ob = prod.find((r) => r.material_code === 'overburden');
assert.equal(lgo.trips, 20); assert.equal(lgo.qty, 560); assert.equal(lgo.pit_code, 'PIT-A');
assert.equal(ob.qty, 110, 'overburden in BCM, kept apart from tonnes');
assert.equal(lgo.qty_dry, 98, 'dry tonnes only from trips that have moisture: 140 x 0.7');

// trip against the truck log
const trk = [seg('a', 'HAUL', 6, 12), seg('b', 'BD', 12, 14)];
assert.equal(C.checkTripVsLog({ first_at: T(7), last_at: T(11) }, trk, codes).flag, 'OK');
assert.equal(C.checkTripVsLog({ first_at: T(11), last_at: T(13) }, trk, codes).flag, 'WARN', 'trip window runs into a breakdown');
assert.equal(C.checkTripVsLog({ first_at: T(7), last_at: T(8) }, [seg('b', 'BD', 12, 14)], codes).flag, 'WARN', 'no haul hours logged');

// stockpile book: opening 1000 + in 420 = 1420; survey 1500 is 5.6 percent over
const isSp = (l) => l.startsWith('SP');
const open = [{ stockpile_code: 'SP-1', grade_class: 'LGO', as_of_date: '2026-12-01', tonnes: 1000 }];
const book = C.stockBook(open, trips.filter((t) => !t.is_deleted && t.material_code === 'limonite' && !t.moisture_pct), isSp);
assert.equal(book.length, 1); assert.equal(book[0].book_closing_t, 1420);
const sv = { work_date: '2026-12-16', stockpile_code: 'SP-1', grade_class: 'LGO', survey_t: 1500 };
const cs = C.checkSurvey(sv, book, 0.05, open[0]);
assert.deepEqual([cs.diff_pct, cs.flag], [5.6, 'WARN']);
assert.equal(C.checkSurvey({ ...sv, survey_t: 1450 }, book, 0.05, open[0]).flag, 'OK');
assert.equal(C.checkSurvey({ ...sv, grade_class: 'MGO' }, book).flag, 'NO BOOK');
// load out of a pile reduces it
const out = C.stockBook(open, [{ work_date: '2026-12-10', source_location: 'SP-1', dest_location: 'JETTY', material_code: 'limonite', grade_class: 'LGO', trips: 10, qty: 300 }], isSp);
assert.equal(out[0].book_closing_t, 700);
// movements on or before the opening date are already inside the opening figure
assert.equal(C.stockBook(open, [{ work_date: '2026-12-01', source_location: 'X', dest_location: 'SP-1', material_code: 'limonite', grade_class: 'LGO', trips: 1, qty: 50 }], isSp).length, 0);

// fuel
assert.equal(C.litresPerEngineHour(180, 9), 20);
assert.equal(C.litresPerEngineHour(180, 0), null);
const tb = C.tankBook({ dip_at: T(6), litres: 5000 }, [{ received_at: T(8), litres: 2000 }, { received_at: T(5), litres: 999 }], [{ issued_at: T(9), litres: 300 }, { issued_at: T(10), litres: 200 }]);
assert.equal(tb.book_l, 6500, 'receipts and issues before the dip are ignored');
const dips = [{ id: 'd1', tank_code: 'T1', dip_at: T(6), litres: 5000 }, { id: 'd2', tank_code: 'T1', dip_at: T(20), litres: 6400 }, { id: 'x', tank_code: 'T2', dip_at: T(7), litres: 1 }];
const recs = [{ tank_code: 'T1', received_at: T(8), litres: 2000 }, { tank_code: 'T1', received_at: T(21), litres: 50 }];
const iss = [{ tank_code: 'T1', issued_at: T(9), litres: 300 }, { tank_code: 'T2', issued_at: T(9), litres: 999 }];
assert.equal(C.tankBookAt('T1', T(19), dips, recs, iss).book_l, 6700, 'book at a moment: last earlier dip + receipts - issues up to that moment, this tank only');
assert.equal(C.tankBookAt('T1', T(20), dips, recs, iss, 'd2').book_l, 6700, 'the dip being checked is not its own base');
assert.equal(C.tankBookAt('T1', T(5), dips, recs, iss), null, 'no earlier dip: no book');
assert.equal(C.checkDip(6400, { book_l: 6700 }, 2).flag, 'WARN', 'dip 300 L (4.5%) under book: warn at 2%');
assert.equal(C.checkDip(6650, { book_l: 6700 }, 2).flag, 'OK');
assert.equal(C.checkDip(10, null, 2).flag, 'OK', 'first dip of a tank has nothing to compare');

// fuel ratio: litres split by each unit's trips; a unit with no trips spreads by the day's trip share
{
  const sh = [{ id: 's1', asset_code: 'DT-01' }, { id: 's2', asset_code: 'DT-02' }, { id: 'sx', asset_code: 'EX-01' }];
  const tr = [
    { work_date: 'D', contractor_code: 'K1', truck_shift_id: 's1', loader_shift_id: 'sx', material_code: 'overburden', trips: 10, qty: 200 },
    { work_date: 'D', contractor_code: 'K1', truck_shift_id: 's2', loader_shift_id: 'sx', material_code: 'limonite', trips: 10, qty: 250 },
  ];
  const fi = [
    { work_date: 'D', contractor_code: 'K1', asset_code: 'DT-01', litres: 100 },   // all overburden
    { work_date: 'D', contractor_code: 'K1', asset_code: 'EX-01', litres: 200 },   // loaded both: 100 + 100
    { work_date: 'D', contractor_code: 'K1', asset_code: 'DZ-01', litres: 40 },    // no trips: day share 20 + 20
    { work_date: 'D', contractor_code: 'K2', asset_code: 'DT-09', litres: 30 },    // contractor with no trips
  ];
  const fr = C.fuelRatio(fi, tr, sh), get = (c, m) => fr.find(r => r.contractor_code === c && r.material_code === m);
  assert.equal(get('K1', 'overburden').litres, 220); assert.equal(get('K1', 'overburden').fr, 1.1); assert.equal(get('K1', 'overburden').unit, 'L/BCM');
  assert.equal(get('K1', 'limonite').litres, 120); assert.equal(get('K1', 'limonite').fr, 0.48); assert.equal(get('K1', 'limonite').unit, 'L/t');
  assert.equal(get('K2', '').litres, 30, 'fuel of a contractor day with no trips is kept, with no ratio');
  assert.equal(get('K2', '').fr, null);
}

// weather from F02: rain and slippery delays per pit, overlaps across units counted once
{
  const wcodes = [{ code: 'D-RAIN', category: 'D', delay_code: 'rain' }, { code: 'D-SLIPPERY', category: 'D', delay_code: 'slippery' }, { code: 'HAUL', category: 'E' }];
  const pitOf = (l) => ({ 'BLK-A1': 'PIT-A', 'BLK-B1': 'PIT-B' }[l] ?? '');
  const sg = [
    { asset_code: 'DT-01', activity_code: 'D-RAIN', location_code: 'BLK-A1', start_at: T(8), end_at: T(10) },
    { asset_code: 'DT-02', activity_code: 'D-RAIN', location_code: 'BLK-A1', start_at: T(9), end_at: T(11) },     // same rain: 8 to 11 = 3 h
    { asset_code: 'DT-01', activity_code: 'D-SLIPPERY', location_code: 'BLK-A1', start_at: T(11), end_at: T(12.5) },
    { asset_code: 'DT-03', activity_code: 'D-RAIN', location_code: 'BLK-B1', start_at: T(14), end_at: T(15) },
    { asset_code: 'DT-04', activity_code: 'HAUL', location_code: 'BLK-A1', start_at: T(6), end_at: T(8) },        // not weather
    { asset_code: 'DT-05', activity_code: 'D-RAIN', location_code: '', start_at: T(6), end_at: T(7) },            // no location
  ];
  const wh = C.weatherHours(C.weatherFromLog(sg, wcodes, pitOf));
  assert.equal(wh['PIT-A'].rain_h, 3, 'rain logged by two units at the same time counts once');
  assert.equal(wh['PIT-A'].slippery_h, 1.5);
  assert.equal(wh['PIT-A'].units, 2);
  assert.equal(wh['PIT-B'].rain_h, 1);
  assert.equal(wh[''].rain_h, 1, 'a delay with no location is kept under no pit');
}

// plan side: same rule as the Excel calendar (EWH does not subtract others; total delay does)
const spo = { shifts_per_day: 2, hours_per_shift: 12, breakdown_hours: 2, slippery_factor: 0.5, delays: { daily_meeting: 15, rest_meal: 60, friday_pray: 60, survey_gc: 30 } };
const wk = { day_off: false, rain_hour: 2, survey_gc_hour: 0, break_fasting_hour: 0, others_hour: 1, dow: 3 };
assert.equal(C.planDay(spo, wk).mohh, 24);
assert.equal(C.planDay(spo, wk).ewh_plan, 16.5);
assert.equal(C.planDay(spo, { ...wk, dow: 5 }).ewh_plan, 15.5, 'Friday prayer applies on Fridays only');
assert.equal(C.planDay(spo, { ...wk, dow: 5 }).total_delay_plan, 7.5);
assert.equal(C.planDay(spo, { ...wk, day_off: true }).mohh, 0);
// F06: assay warnings and samples waiting for an assay (WA)
assert.deepEqual(C.assayWarnings({ ni_pct: 4.2, moisture_pct: 30 }), ['ni_high']);
assert.deepEqual(C.assayWarnings({ ni_pct: 1.5, moisture_pct: 12 }), ['moisture_range']);
assert.deepEqual(C.assayWarnings({ ni_pct: null, moisture_pct: null }), [], 'empty means not measured, never a warning');
{
  const smp = [{ id: 's1', work_date: '2026-12-10' }, { id: 's2', work_date: '2026-12-15' }, { id: 's3', work_date: '2026-12-16' }, { id: 's4', work_date: '2026-12-01', is_deleted: true }];
  const wa = C.waitingAssay(smp, [{ sample_id: 's3' }], '2026-12-16', 3);
  assert.deepEqual(wa.map((x) => [x.id, x.days, x.late]), [['s1', 6, true], ['s2', 1, false]]);
}

// F07: survey state per stockpile and class; WS = tonnes moved in after the last survey
{
  const isSp = (c) => c === 'SP1';
  const trips = [
    { work_date: '2026-12-10', dest_location: 'SP1', source_location: 'PIT', grade_class: 'MGO', trips: 10, factor_used: 20 },
    { work_date: '2026-12-12', dest_location: 'SP1', source_location: 'PIT', grade_class: 'MGO', trips: 5, factor_used: 20 },
  ];
  const open = [{ stockpile_code: 'SP1', grade_class: 'MGO', as_of_date: '2026-12-01', tonnes: 1000 }];
  const book = C.stockBook(open, trips, isSp);
  const st = C.surveyState(book, [{ work_date: '2026-12-11', stockpile_code: 'SP1', grade_class: 'MGO', survey_t: 1300 }], open, 0.05);
  assert.equal(st.length, 1);
  assert.equal(st[0].book_t, 1300, 'book now = 1000 + 200 + 100');
  assert.equal(st[0].last_survey.book_closing_t, 1200, 'survey compared with the book of its own date');
  assert.equal(st[0].last_survey.flag, 'WARN', '1300 against 1200 is 8.3 percent');
  assert.equal(st[0].ws_t, 100, 'only the 12 Dec move came after the survey');
  const none = C.surveyState(book, [], open);
  assert.equal(none[0].last_survey, null);
  assert.equal(none[0].ws_t, 300, 'never surveyed: everything moved in waits for a survey');
}

// F10: drafts of a date and shift; a unit with an hour meter and no readings is held back (K4)
{
  const data = {
    ev_unit_shift: [
      { id: 'u1', work_date: '2026-12-16', shift_code: 'DAY', asset_code: 'DT-01', hm_start: 100, hm_end: 110, status: 'draft' },
      { id: 'u2', work_date: '2026-12-16', shift_code: 'DAY', asset_code: 'DT-02', hm_start: null, hm_end: null, status: 'draft' },
      { id: 'u3', work_date: '2026-12-16', shift_code: 'DAY', asset_code: 'LV-01', status: 'draft' },
      { id: 'u4', work_date: '2026-12-16', shift_code: 'NIGHT', asset_code: 'DT-01', hm_start: 1, hm_end: 2, status: 'draft' },
      { id: 'u5', work_date: '2026-12-16', shift_code: 'DAY', asset_code: 'DT-03', hm_start: 1, hm_end: 2, status: 'submitted' },
    ],
    ev_fuel_dip: [{ id: 'd1', work_date: '2026-12-16', status: 'draft' }, { id: 'd2', work_date: '2026-12-15', status: 'draft' }],
    ev_hazard: [{ id: 'h1', work_date: '2026-12-16', shift_code: 'DAY', status: 'draft', is_deleted: true }],
  };
  const assets = [{ asset_code: 'DT-01' }, { asset_code: 'DT-02', has_hour_meter: true }, { asset_code: 'LV-01', has_hour_meter: false }];
  const { ready, held } = C.dayDrafts(data, '2026-12-16', 'DAY', assets);
  assert.deepEqual(ready.map((x) => x.rec.id).sort(), ['d1', 'u1', 'u3']);
  assert.deepEqual(held.map((x) => [x.rec.id, x.why]), [['u2', 'hour_meter']]);
}
console.log('prod_calc: all passed');

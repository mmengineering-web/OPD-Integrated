// Production sync (src/lib/prod/sync.js) with an in-memory database and a fake supabase-js client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { payload, byDepth, push, pull } from '../src/lib/prod/sync.js';

const PK = { pd_location: 'location_code', pd_setting: 'key', pd_list_item: ['list_key', 'code'], pd_plan: ['contractor_code', 'work_date', 'kind', 'pit_code'], pd_foreman: 'id',
  ev_unit_shift: 'id', ev_activity: 'id', ev_trip: 'id', ev_fuel_issue: 'id' };
const MASTER = ['pd_list_item', 'pd_setting', 'pd_activity_code', 'pd_location', 'pd_asset', 'pd_foreman', 'pd_operator', 'pd_fuel_tank',
  'pd_stockpile_open', 'pd_truck_factor', 'pd_spo', 'pd_spo_delay', 'pd_calendar', 'pd_plan'];
const ALL = [...MASTER, 'ev_unit_shift', 'ev_activity', 'ev_trip', 'ev_fuel_receipt', 'ev_fuel_dip', 'ev_fuel_issue', 'ev_stock_survey', 'ev_rain_gauge',
  'ev_sample', 'ev_assay', 'ev_hse_day', 'ev_hazard', 'ev_manpower', 'ev_work_progress'];
const pkOf = (tbl, r) => [PK[tbl] || 'id'].flat().map((k) => r[k] ?? '').join('|');

function fakeDb() {
  const db = {};
  for (const t of ALL) {
    const m = new Map();
    // like Dexie: a table with a multi-column key is read with an array key; a joined string finds nothing
    const get = async (k) => (Array.isArray(PK[t]) ? (Array.isArray(k) ? m.get(k.join('|')) : undefined) : m.get(k));
    db[t] = { m, get, put: async (r) => { m.set(pkOf(t, r), r); }, bulkPut: async (rs) => rs.forEach((r) => m.set(pkOf(t, r), r)),
      toArray: async () => [...m.values()], clear: async () => m.clear() };
  }
  const ob = new Map(); let seq = 0;
  db.outbox = { m: ob, toArray: async () => [...ob.values()], delete: async (s) => ob.delete(s), update: async (s, ch) => ob.set(s, { ...ob.get(s), ...ch }) };
  const D = { db, PK: { ...Object.fromEntries(ALL.map((t) => [t, 'id'])), ...PK } };
  D.save = (tbl, r) => { r.updated_at ??= 't1'; db[tbl].m.set(pkOf(tbl, r), r); seq++; ob.set(seq, { seq, key: `${tbl}:${pkOf(tbl, r)}`, tbl, rec_id: pkOf(tbl, r) }); };
  D.replaceMaster = async (tbl, rows) => {
    const waiting = new Set([...ob.values()].filter((o) => o.tbl === tbl).map((o) => o.key));
    const keep = [...db[tbl].m.values()].filter((r) => waiting.has(`${tbl}:${pkOf(tbl, r)}`));
    db[tbl].m.clear(); rows.filter((r) => !waiting.has(`${tbl}:${pkOf(tbl, r)}`)).forEach((r) => db[tbl].m.set(pkOf(tbl, r), r)); keep.forEach((r) => db[tbl].m.set(pkOf(tbl, r), r));
  };
  return D;
}

/** Records every call. `refuse(tbl, rows)` returns an error message for a request the "server" refuses. */
function fakeClient({ refuse = () => null, down = false, server = {} } = {}) {
  const calls = [];
  const res = (msg) => ({ error: msg ? { message: msg } : null });
  const client = {
    calls,
    from: (tbl) => ({
      upsert: async (rows, opt) => { if (down) throw new TypeError('Failed to fetch'); calls.push({ op: 'upsert', tbl, rows, opt }); return res(refuse(tbl, rows)); },
      select: () => {
        const f = []; let from = 0;
        const q = { order: () => q, gte: (c, v) => { f.push((r) => r[c] >= v); return q; }, in: (c, vs) => { f.push((r) => vs.includes(r[c])); return q; },
          range: async (a) => { from = a; const rows = (server[tbl] || []).filter((r) => f.every((g) => g(r))); return { data: rows.slice(from, from + 1000), error: null }; } };
        calls.push({ op: 'select', tbl });
        return q;
      },
    }),
    rpc: async (fn, args) => { if (down) throw new TypeError('Failed to fetch'); calls.push({ op: 'rpc', fn, args }); return res(refuse('rpc', args)); },
  };
  return client;
}

const shift = (id, extra = {}) => ({ id, client_id: id, work_date: '2026-12-16', shift_code: 'DAY', contractor_code: 'C1', foreman_id: 'f1', asset_code: 'DT-1',
  shift_start: '2026-12-16T06:00:00Z', shift_end: '2026-12-16T18:00:00Z', status: 'submitted', is_deleted: false, created_at: 'c', ...extra });

test('payload: server columns only, plan pit never null', () => {
  const p = payload('ev_trip', { id: 'x', trips: 3, qty: 60, factor_used: 20, submitted_by: 'u', updated_at: 't', helper: 1 });
  assert.deepEqual(Object.keys(p).sort(), ['factor_used', 'id', 'trips']);
  assert.equal(payload('pd_plan', { contractor_code: 'C1', work_date: '2026-12-01', kind: 'ob', pit_code: null, plan_value: 5 }).pit_code, '');
});

test('push: a settings row with a multi-column key (a contractor) is sent, not dropped', async () => {
  const D = fakeDb(), c = fakeClient();
  D.save('pd_list_item', { list_key: 'contractor', code: 'K1', label: 'Kontraktor Satu', is_active: true });
  const r = await push(D, c);
  assert.deepEqual(r, { sent: 1, failed: 0 });
  const up = c.calls.find((x) => x.tbl === 'pd_list_item');
  assert.equal(up?.rows[0].code, 'K1', 'the contractor reached the server');
  assert.equal(D.db.outbox.m.size, 0);
  assert.equal(D.db.pd_list_item.m.size, 1, 'the row stays on the device');
});

test('byDepth: a pit goes before its block, the block before its bench', () => {
  const rows = [{ location_code: 'BENCH', parent_code: 'BLK' }, { location_code: 'BLK', parent_code: 'PIT' }, { location_code: 'PIT', parent_code: null }];
  assert.deepEqual(byDepth(rows).map((r) => r.location_code), ['PIT', 'BLK', 'BENCH']);
});

test('push: settings first, a unit shift with its segments in one call, then trips; the outbox empties', async () => {
  const D = fakeDb(), c = fakeClient();
  D.save('ev_trip', { id: 't1', truck_shift_id: 's1', trips: 2, qty: 40 });
  D.save('ev_activity', { id: 'a1', unit_shift_id: 's1', start_at: 'x', end_at: 'y', activity_code: 'HAUL' });
  D.save('ev_unit_shift', shift('s1'));
  D.save('pd_location', { location_code: 'BLK', name: 'Block', kind: 'block', parent_code: 'PIT' });
  D.save('pd_location', { location_code: 'PIT', name: 'Pit', kind: 'pit', parent_code: null });
  D.save('pd_plan', { contractor_code: 'C1', work_date: '2026-12-01', kind: 'ob', pit_code: null, plan_value: 5 });
  const r = await push(D, c);
  assert.deepEqual(c.calls.map((x) => x.tbl || x.fn), ['pd_location', 'pd_plan', 'pd_push_shift', 'ev_trip']);
  assert.deepEqual(c.calls[0].rows.map((x) => x.location_code), ['PIT', 'BLK']);
  assert.equal(c.calls[1].opt.onConflict, 'contractor_code,work_date,kind,pit_code');
  assert.equal(c.calls[2].args.p_shift.id, 's1');
  assert.deepEqual(c.calls[2].args.p_acts.map((a) => a.id), ['a1']);
  assert.equal('qty' in c.calls[3].rows[0], false, 'qty is computed by the server');
  assert.equal(D.db.outbox.m.size, 0);
  assert.deepEqual(r, { sent: 6, failed: 0 });
});

test('push: segments of a shift already on the server go with the local shift row', async () => {
  const D = fakeDb(), c = fakeClient();
  D.db.ev_unit_shift.m.set('s2', shift('s2', { status: 'draft' }));   // synced earlier: not in the outbox
  D.save('ev_activity', { id: 'a2', unit_shift_id: 's2', start_at: 'x', end_at: 'y', activity_code: 'HAUL' });
  await push(D, c);
  assert.equal(c.calls[0].fn, 'pd_push_shift');
  assert.equal(c.calls[0].args.p_shift.status, 'draft');
  assert.equal(D.db.outbox.m.size, 0);
});

test('push: a refused row is marked with the server message, the others still go', async () => {
  const D = fakeDb();
  const c = fakeClient({ refuse: (tbl, rows) => (tbl === 'ev_trip' && rows.some((r) => r.id === 'bad') ? 'No truck factor for HD / overburden.' : null) });
  D.save('ev_trip', { id: 'good', trips: 1 });
  D.save('ev_trip', { id: 'bad', trips: 1 });
  const r = await push(D, c);
  const left = [...D.db.outbox.m.values()];
  assert.equal(left.length, 1);
  assert.equal(left[0].rec_id, 'bad');
  assert.match(left[0].err, /No truck factor/);
  assert.deepEqual(r, { sent: 1, failed: 1 });
});

test('push: a refused unit shift keeps its segments queued too', async () => {
  const D = fakeDb(), c = fakeClient({ refuse: (tbl) => (tbl === 'rpc' ? 'Hour meter start and end are required before you submit.' : null) });
  D.save('ev_unit_shift', shift('s3'));
  D.save('ev_activity', { id: 'a3', unit_shift_id: 's3', start_at: 'x', end_at: 'y', activity_code: 'HAUL' });
  await push(D, c);
  assert.equal([...D.db.outbox.m.values()].filter((o) => o.err).length, 2);
});

test('push: no network stops the run and keeps everything queued', async () => {
  const D = fakeDb(), c = fakeClient({ down: true });
  D.save('ev_trip', { id: 't9', trips: 1 });
  await assert.rejects(push(D, c), /Failed to fetch/);
  assert.equal(D.db.outbox.m.size, 1);
  assert.equal([...D.db.outbox.m.values()][0].err, undefined);
});

test('push: a row edited again while sending stays queued', async () => {
  const D = fakeDb(), c = fakeClient();
  D.save('ev_trip', { id: 't5', trips: 1, updated_at: 't1' });
  const up = c.from;
  c.from = (tbl) => { const q = up(tbl); return { ...q, upsert: async (...a) => { D.db.ev_trip.m.set('t5', { id: 't5', trips: 2, updated_at: 't2' }); return q.upsert(...a); } }; };
  await push(D, c);
  assert.equal(D.db.outbox.m.size, 1);
});

test('pull: settings replace the local copy except rows waiting; recent entries come down, waiting ones are not overwritten', async () => {
  const D = fakeDb();
  D.db.pd_setting.m.set('old', { key: 'old', value: '1' });
  D.save('pd_setting', { key: 'mine', value: 'local' });
  D.save('ev_trip', { id: 'tw', trips: 9 });
  const server = {
    pd_setting: [{ key: 'hm_tolerance_pct', value: '10' }, { key: 'mine', value: 'server' }],
    ev_unit_shift: [shift('s1', { work_date: '2026-12-15' }), shift('s0', { work_date: '2026-11-01' })],
    ev_activity: [{ id: 'a1', unit_shift_id: 's1' }, { id: 'a0', unit_shift_id: 's0' }],
    ev_trip: [{ id: 'tw', trips: 1, work_date: '2026-12-15' }, { id: 'tn', trips: 4, work_date: '2026-12-15', is_deleted: true }],
  };
  const r = await pull(D, fakeClient({ server }), { days: 14, today: new Date('2026-12-17T00:00:00Z') });
  assert.deepEqual([...D.db.pd_setting.m.keys()].sort(), ['hm_tolerance_pct', 'mine']);
  assert.equal(D.db.pd_setting.m.get('mine').value, 'local');
  assert.deepEqual([...D.db.ev_unit_shift.m.keys()], ['s1'], 'only the last 14 days');
  assert.deepEqual([...D.db.ev_activity.m.keys()], ['a1'], 'segments of the pulled shifts');
  assert.equal(D.db.ev_trip.m.get('tw').trips, 9, 'a row waiting to be sent is not overwritten');
  assert.equal(D.db.ev_trip.m.get('tn').is_deleted, true, 'a deletion on another device arrives');
  assert.equal(r.master, 2);
});

test('push: F06 to F09 rows go after the unit shifts, a sample before its assay, local helpers never sent', async () => {
  const D = fakeDb(), c = fakeClient();
  D.save('ev_assay', { id: 'as1', sample_id: 'sm1', work_date: '2026-12-16', ni_pct: 1.5, status: 'draft', label: 'x' });
  D.save('ev_work_progress', { id: 'w1', work_date: '2026-12-16', location_code: 'RD', work_item: 'Road', category: 'ROAD', progress_pct: 40, status: 'draft' });
  D.save('ev_hazard', { id: 'h1', work_date: '2026-12-16', shift_code: 'DAY', location_code: 'RD', category: 'ROAD', risk_level: 'low', description: 'd', action: 'a', owner: 'o', due_date: '2026-12-20', repair_status: 'open', status: 'draft' });
  D.save('ev_sample', { id: 'sm1', work_date: '2026-12-16', shift_code: 'DAY', sample_no: 'GC-1', sample_type: 'GC', location_code: 'B1', increments: 10, status: 'draft' });
  D.save('ev_unit_shift', shift('s1'));
  const r = await push(D, c);
  assert.deepEqual(r, { sent: 5, failed: 0 });
  const order = c.calls.map((x) => x.tbl ?? x.fn);
  assert.deepEqual(order, ['pd_push_shift', 'ev_sample', 'ev_assay', 'ev_hazard', 'ev_work_progress']);
  assert.equal('label' in c.calls[2].rows[0], false);
});

test('pull: F06 to F09 entries of the last days come down', async () => {
  const D = fakeDb();
  const server = { ev_sample: [{ id: 'sm1', work_date: '2026-12-15' }, { id: 'old', work_date: '2026-10-01' }], ev_hse_day: [{ id: 'hd1', work_date: '2026-12-16' }] };
  await pull(D, fakeClient({ server }), { today: new Date('2026-12-17T00:00:00Z') });
  assert.deepEqual([...D.db.ev_sample.m.keys()], ['sm1']);
  assert.deepEqual([...D.db.ev_hse_day.m.keys()], ['hd1']);
});

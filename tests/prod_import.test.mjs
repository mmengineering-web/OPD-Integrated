// Unit tests for the production importer (src/lib/prod/importer.js). Run: node tests/prod_import.test.mjs
import assert from 'node:assert/strict';
import { cellValue, parseBook, templateSheets, SHEETS } from '../src/lib/prod/importer.js';

assert.deepEqual(cellValue('code', ' dt-01 '), { v: 'DT-01' });
assert.deepEqual(cellValue('num', '12,5'), { v: 12.5 }, 'a decimal comma is read');
assert.ok(cellValue('num', -1).err);
assert.ok(cellValue('pct', 140).err);
assert.ok(cellValue('int', 2.5).err);
assert.deepEqual(cellValue('date', new Date(2026, 11, 16)), { v: '2026-12-16' }, 'an Excel date cell');
assert.ok(cellValue('date', '16/12/2026').err);
assert.deepEqual(cellValue('time', '6:30'), { v: '06:30' });
assert.deepEqual(cellValue('enum', 'lgo', ['LGO', 'MGO']), { v: 'LGO' }, 'choices ignore case');
assert.deepEqual(cellValue('bool', 'Ya'), { v: true });
assert.deepEqual(cellValue('num', ''), { v: null }, 'empty stays empty, never 0');

const ctx = { today: '2026-12-17', isAdmin: false, samples: [{ id: 'old', sample_no: 'GC-9' }], now: '2026-12-17T10:00:00Z' };
const res = parseBook({
  Samples: [
    { work_date: '2026-12-16', shift_code: 'day', sample_no: 'gc-1', sample_type: 'GC', location_code: 'blk-1', increments: 10 },
    { work_date: '2026-12-18', shift_code: 'DAY', sample_no: 'GC-2', sample_type: 'GC', location_code: 'BLK-1', increments: 10 },
    { work_date: null, shift_code: null, sample_no: null, sample_type: null, location_code: null, increments: null },
  ],
  'Lab results': [
    { sample_no: 'GC-1', work_date: '2026-12-17', ni_pct: 1.6 },
    { sample_no: 'GC-9', work_date: '2026-12-17', fe_pct: 40 },
    { sample_no: 'GC-404', work_date: '2026-12-17', ni_pct: 1 },
    { sample_no: 'GC-1', work_date: '2026-12-17' },
  ],
  'Tank dips': [{ work_date: '2026-12-16', tank_code: 'ft-1', time: '06:00', litres: 5000 }],
  Units: [{ asset_code: 'DT-01', asset_group: 'DT' }],
}, ctx);
const by = Object.fromEntries(res.map((r) => [r.name, r]));
assert.equal(by.Samples.ok.length, 1);
assert.equal(by.Samples.ok[0].sample_no, 'GC-1');
assert.equal(by.Samples.ok[0].status, 'draft');
assert.deepEqual(by.Samples.bad.map((b) => b.row), [3], 'future date refused (row 3); the blank line is skipped');
assert.equal(by['Lab results'].ok.length, 2, 'a result finds its sample in the same file or on the device');
assert.equal(by['Lab results'].ok[0].sample_id, by.Samples.ok[0].id);
assert.equal('sample_no' in by['Lab results'].ok[0], false, 'sample_no is not a server column of ev_assay');
assert.deepEqual(by['Lab results'].bad.map((b) => b.row), [4, 5]);
assert.equal(by['Tank dips'].ok[0].tank_code, 'FT-1');
assert.equal(by['Tank dips'].ok[0].dip_at, new Date('2026-12-16T06:00:00').toISOString());
assert.equal('time' in by['Tank dips'].ok[0], false);
assert.equal(by.Units.ok.length, 0, 'settings need a site admin');
assert.match(by.Units.bad[0].why, /site admin/);
const admin = parseBook({ Units: [{ asset_code: 'dt-01', asset_group: 'DT' }] }, { ...ctx, isAdmin: true });
assert.deepEqual(admin[0].ok[0], { asset_code: 'DT-01', asset_group: 'DT', truck_type: null, contractor_code: null, has_hour_meter: true, is_active: true });

const tpl = templateSheets();
assert.equal(tpl.length, SHEETS.length + 1);
assert.deepEqual(tpl.find((s) => s.name === 'Hazards').header.slice(0, 3), ['work_date', 'shift_code', 'location_code']);
console.log('prod_import: all passed');

// Production: starter lists and defaults. Nothing here is specific to one site.
// A new site starts from these and its admin edits them in Settings (contractors, shifts, pits, stockpiles, codes, truck factors).
// The 14 delay categories are the CAN working-hour delay categories (calendar and SPO sheets), so reports stay comparable across sites.
import { L } from '../core/lang.js';

export const STATUS = ['draft', 'submitted', 'checked', 'approved', 'returned'];
export const GRADE_CLASSES = ['LGO', 'MGO', 'HGO', 'LGOB'];
export const LOCATION_KINDS = ['pit', 'block', 'bench', 'stockpile', 'waste_dump', 'road', 'workshop', 'fuel_station', 'parking', 'jetty', 'lab', 'other'];
export const PLAN_KINDS = ['soil', 'ob', 'quarry', 'lgo', 'mgo', 'hgo', 'shipment'];

/** Delay categories, in the order of the calendar sheet. `fixed` = taken from the SPO minutes per shift. */
export const DELAY_CATEGORIES = [
  { code: 'rain', en: 'Rain', id: 'Hujan' },
  { code: 'slippery', en: 'Slippery road', id: 'Jalan licin' },
  { code: 'daily_meeting', en: 'Daily meeting', id: 'Rapat harian' },
  { code: 'safety_talk', en: 'Safety talk', id: 'Safety talk' },
  { code: 'friday_pray', en: 'Friday prayer', id: 'Sholat Jumat' },
  { code: 'rest_meal', en: 'Rest and meal', id: 'Istirahat dan makan' },
  { code: 'refuel_p2h', en: 'Refuel and P2H', id: 'Isi BBM dan P2H' },
  { code: 'relocation', en: 'Relocation', id: 'Pindah lokasi' },
  { code: 'prepare_point', en: 'Prepare work point', id: 'Persiapan titik kerja' },
  { code: 'shift_change', en: 'Shift change', id: 'Pergantian shift' },
  { code: 'survey_gc', en: 'Survey and grade control', id: 'Survey dan grade control' },
  { code: 'tower_lamp', en: 'Tower lamp', id: 'Tower lamp' },
  { code: 'break_fasting', en: 'Break fasting', id: 'Buka puasa' },
  { code: 'others', en: 'Others', id: 'Lainnya' },
];
export const delayLabel = (code) => { const d = DELAY_CATEGORIES.find((x) => x.code === code); return d ? L(d.en, d.id) : code; };

// Starter activity codes. category: E effective, D delay, B breakdown, X not scheduled.
// engine_on: counts toward engine hours (checked against the hour meter). needs_location: the foreman must pick a place.
const a = (code, en, id, category, extra = {}) => ({ code, en, id, category, delay_code: null, breakdown_kind: null, engine_on: false, produces: 'none', needs_location: false, is_active: true, ...extra });
export const DEFAULT_ACTIVITY_CODES = [
  a('LOAD', 'Loading', 'Loading', 'E', { engine_on: true, produces: 'load', needs_location: true }),
  a('DIG', 'Digging / cutting', 'Penggalian', 'E', { engine_on: true, produces: 'dig', needs_location: true }),
  a('HAUL', 'Hauling', 'Hauling', 'E', { engine_on: true, produces: 'haul' }),
  a('DUMP', 'Dumping', 'Dumping', 'E', { engine_on: true, produces: 'dump', needs_location: true }),
  a('SPREAD', 'Spreading / dozing', 'Perataan / dozing', 'E', { engine_on: true, produces: 'spread', needs_location: true }),
  a('SUPPORT', 'Support work (road, grader, compactor)', 'Pekerjaan pendukung', 'E', { engine_on: true, produces: 'support', needs_location: true }),
  a('CONSTR', 'Construction', 'Konstruksi', 'E', { engine_on: true, produces: 'construction', needs_location: true }),
  ...DELAY_CATEGORIES.map((d) => a(`D-${d.code.toUpperCase()}`, d.en, d.id, 'D', { delay_code: d.code, engine_on: ['relocation', 'prepare_point', 'refuel_p2h'].includes(d.code) })),
  a('BD-SCH', 'Breakdown, scheduled service', 'Breakdown terjadwal (service)', 'B', { breakdown_kind: 'scheduled' }),
  a('BD-UNS', 'Breakdown, unscheduled', 'Breakdown tidak terjadwal', 'B', { breakdown_kind: 'unscheduled' }),
  a('BD-ACC', 'Breakdown, accident', 'Breakdown, kecelakaan', 'B', { breakdown_kind: 'accident' }),
  a('X-NOOP', 'Not scheduled (no operator, no work)', 'Tidak dijadwalkan', 'X'),
];

export const DEFAULT_LISTS = {
  shift: [{ code: 'DAY', label: 'Day' }, { code: 'NIGHT', label: 'Night' }],
  material: [{ code: 'overburden', label: 'Overburden' }, { code: 'limonite', label: 'Limonite' }, { code: 'saprolite', label: 'Saprolite' }, { code: 'waste', label: 'Waste' }, { code: 'soil', label: 'Soil' }, { code: 'quarry', label: 'Quarry' }],
  asset_group: [{ code: 'EXC', label: 'Excavator' }, { code: 'DT', label: 'Dump truck' }, { code: 'DOZER', label: 'Dozer' }, { code: 'GRADER', label: 'Grader' }, { code: 'COMPAC', label: 'Compactor' }, { code: 'BREAKER', label: 'Breaker' }, { code: 'FT', label: 'Fuel truck' }, { code: 'WT', label: 'Water truck' }, { code: 'LV', label: 'Light vehicle' }, { code: 'LT', label: 'Light tower' }],
  hazard_category: [{ code: 'UNSAFE_ACT', label: 'Unsafe act' }, { code: 'UNSAFE_COND', label: 'Unsafe condition' }, { code: 'ROAD', label: 'Road and traffic' }, { code: 'EQUIPMENT', label: 'Equipment' }, { code: 'ENVIRONMENT', label: 'Environment' }, { code: 'OTHER', label: 'Other' }],
  mp_role: [{ code: 'MANAGER', label: 'Manager' }, { code: 'SPT', label: 'Superintendent' }, { code: 'SPV', label: 'Supervisor' }, { code: 'FOREMAN', label: 'Foreman' }, { code: 'OPERATOR', label: 'Operator' }, { code: 'DRIVER', label: 'Driver' }, { code: 'MECHANIC', label: 'Mechanic' }, { code: 'HELPER', label: 'Helper' }, { code: 'OTHER', label: 'Other' }],
  work_category: [{ code: 'ROAD', label: 'Road' }, { code: 'BRIDGE', label: 'Bridge' }, { code: 'JETTY', label: 'Jetty' }, { code: 'STOCKPILE', label: 'Stockpile pad (ETO / EFO)' }, { code: 'BUILDING', label: 'Building' }, { code: 'INFRA', label: 'Infrastructure' }, { code: 'OTHER', label: 'Other' }],
};

// F06 to F09 fixed choices (the server checks the same values)
export const SAMPLE_TYPES = [{ code: 'GC', en: 'Grade control', id: 'Grade control' }, { code: 'STOCKPILE', en: 'Stockpile', id: 'Stockpile' }, { code: 'DUPLICATE', en: 'Field duplicate', id: 'Duplikat lapangan' }];
export const ASSAY_FIELDS = [['moisture_pct', 'MC'], ['ni_pct', 'Ni'], ['fe_pct', 'Fe'], ['co_pct', 'Co'], ['mgo_pct', 'MgO'], ['sio2_pct', 'SiO2']];
export const RISK_LEVELS = [{ code: 'low', en: 'Low', id: 'Rendah' }, { code: 'medium', en: 'Medium', id: 'Sedang' }, { code: 'high', en: 'High', id: 'Tinggi' }, { code: 'extreme', en: 'Extreme', id: 'Ekstrem' }];
export const REPAIR_STATUS = [{ code: 'open', en: 'Open', id: 'Terbuka' }, { code: 'in_progress', en: 'In progress', id: 'Dikerjakan' }, { code: 'closed', en: 'Closed', id: 'Selesai' }];
/** HSE daily counts. `alert`: above 0 must reach the HSE officer and KTT at once (v2 rule 4.4). */
export const HSE_COUNTS = [
  { k: 'near_miss', en: 'Near miss', id: 'Near miss' }, { k: 'first_aid', en: 'First aid injury', id: 'Cedera P3K' },
  { k: 'medical_treatment', en: 'Medical treatment injury', id: 'Cedera perawatan medis' }, { k: 'lost_time', en: 'Lost time injury', id: 'Cedera hilang waktu kerja', alert: true },
  { k: 'property_damage', en: 'Property damage', id: 'Kerusakan properti' }, { k: 'fire_case', en: 'Fire case', id: 'Kebakaran', alert: true },
  { k: 'env_case', en: 'Environmental case', id: 'Kasus lingkungan', alert: true }, { k: 'fatality', en: 'Fatality', id: 'Fatality', alert: true },
];

export const DEFAULT_SETTINGS = {
  hm_tolerance_pct: 10,        // hour meter against logged engine hours
  coverage_tolerance_pct: 5,   // unlogged time in a shift
  survey_tolerance_pct: 5,     // stockpile survey against book
  fuel_tank_tolerance_pct: 2,  // tank dip against book (K10); placeholder until the site sets its limit
  first_day_of_week: 6,        // 0 Sunday ... 6 Saturday (week-to-date)
  default_shift_hours: 12,
  pa_target_pct: 90,           // availability targets: a figure below its target is shown red (editable by the site admin)
  ma_target_pct: 85,
  ua_target_pct: 80,
  eu_target_pct: 70,
  gc_min_increments: 10,       // F06: fewer increments than this warns (sampling plan; placeholder until the site sets it)
  assay_wait_days: 3,          // F06: a sample waiting longer than this for its assay is flagged (C7)
};

// Which forms a site can switch on. A foreman sees the forms his role and his profile allow.
export const FORMS = [
  { key: 'unit', code: 'F01', en: 'Unit shift', id: 'Shift unit' },
  { key: 'time', code: 'F02', en: 'Time log', id: 'Log waktu' },
  { key: 'trips', code: 'F03', en: 'Trips', id: 'Ritase' },
  { key: 'fuel', code: 'F04', en: 'Fuel', id: 'BBM' },
  { key: 'weather', code: 'F05', en: 'Weather', id: 'Cuaca' },
  { key: 'samples', code: 'F06', en: 'Samples and lab', id: 'Sampel dan lab' },
  { key: 'stock', code: 'F07', en: 'Stockpile survey', id: 'Survey stockpile' },
  { key: 'hse', code: 'F08', en: 'HSE and hazard', id: 'HSE dan hazard' },
  { key: 'manpower', code: 'F09', en: 'Manpower and works', id: 'Manpower dan pekerjaan' },
  { key: 'report', code: 'F10', en: 'Daily foreman report', id: 'Laporan harian foreman' },
];

"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Card, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Field } from "../form-kit";
import { useToast } from "../toast";
import { MasterEditor, type TableDef } from "./master-editor";
import type { Col } from "../record-list";
import { dataChanged, prod, useRows, type PInfo } from "@/lib/prod-boot";
import { DELAY_CATEGORIES, LOCATION_KINDS, GRADE_CLASSES, PLAN_KINDS } from "@/lib/prod/defs.js";

const txt = (k: string, label: string, extra: Partial<Col> = {}): Col => ({ k, label, type: "text", get: r => r[k], ...extra });
const num = (k: string, label: string): Col => ({ k, label, type: "num", get: r => r[k] });
const yes = (k: string, label: string): Col => ({ k, label, type: "enum", get: r => (r[k] ? "yes" : "no"), lab: v => (v === "yes" ? L("Yes", "Ya") : L("No", "Tidak")) });
const act = (): Col => yes("is_active", L("Active", "Aktif"));
const opts = (rows: any[] | undefined, v = "code", t = "label") => (rows ?? []).filter(r => r.is_active !== false).map(r => ({ v: r[v], t: `${r[v]}${r[t] && r[t] !== r[v] ? " · " + r[t] : ""}` })).sort((a, b) => a.t.localeCompare(b.t, undefined, { numeric: true, sensitivity: "base" })); // alphabetical
const listOf = (all: Record<string, any[]>, key: string) => (all.pd_list_item ?? []).filter(r => r.list_key === key);
const contractorOpts = (_r: any, all: Record<string, any[]>) => opts(listOf(all, "contractor"));
const locOpts = (kind?: string) => (_r: any, all: Record<string, any[]>) => opts((all.pd_location ?? []).filter(l => !kind || l.kind === kind), "location_code", "name");

const listDef = (key: string, title: string, hint: string): TableDef => ({
  tbl: "pd_list_item", title, hint, fixed: { list_key: key }, pk: ["list_key", "code"], filter: (r: any) => r.list_key === key,
  fields: [{ k: "code", label: L("Code", "Kode"), required: true, upper: key !== "material", hint: L("Short and fixed. It is stored in every record.", "Singkat dan tetap. Disimpan di setiap data.") },
    { k: "label", label: L("Name", "Nama"), required: true }, { k: "is_active", label: L("Active", "Aktif"), type: "check", def: true }],
  cols: () => [txt("code", L("Code", "Kode")), txt("label", L("Name", "Nama")), act()],
});

export const DEFS: Record<string, TableDef> = {
  contractor: listDef("contractor", L("Contractors", "Kontraktor"), L("Each contractor has its own SPO, calendar, plan and foremen.", "Setiap kontraktor punya SPO, kalender, plan, dan foreman sendiri.")),
  shift: listDef("shift", L("Shifts", "Shift"), L("Shift codes. Start time and hours are set under Rules.", "Kode shift. Jam mulai dan lama shift diatur di Aturan.")),
  material: listDef("material", L("Materials", "Material"), L("What a truck can carry. Truck factors are set per material.", "Material yang diangkut truck. Faktor truck diatur per material.")),
  asset_group: listDef("asset_group", L("Unit groups", "Grup unit"), L("Groups used for availability figures (all dump trucks, all excavators ...).", "Grup untuk angka availability (semua dump truck, semua excavator ...).")),
  truck_type: listDef("truck_type", L("Truck types", "Tipe truck"), L("Create each truck type once (for example HD785, 8x4 hired). Units and Truck factors pick from this list, so a typo cannot break production.", "Buat tiap tipe truck sekali (misalnya HD785, 8x4 sewa). Unit dan Faktor truck memilih dari daftar ini, sehingga salah ketik tidak merusak produksi.")),
  hazard_category: listDef("hazard_category", L("Hazard categories", "Kategori hazard"), L("Categories for hazard reports (F08).", "Kategori untuk laporan hazard (F08).")),
  mp_role: listDef("mp_role", L("Manpower roles", "Jabatan manpower"), L("Roles counted in the manpower form (F09).", "Jabatan yang dihitung di form manpower (F09).")),
  work_category: listDef("work_category", L("Work categories", "Kategori pekerjaan"), L("Categories for works progress (F09).", "Kategori untuk progres pekerjaan (F09).")),
  assets: {
    tbl: "pd_asset", title: L("Units", "Unit"), hint: L("Every machine and vehicle that gets a shift record.", "Setiap alat dan kendaraan yang punya catatan shift."), pk: ["asset_code"], extraTables: ["pd_list_item"],
    fields: [{ k: "asset_code", label: L("Unit code", "Kode unit"), required: true, upper: true, hint: "DT-01, EXC-02 ..." },
      { k: "asset_group", label: L("Group", "Grup"), type: "select", required: true, options: (_r, all) => opts(listOf(all, "asset_group")) },
      { k: "truck_type", label: L("Truck type", "Tipe truck"), type: "select", options: (_r, all) => opts(listOf(all, "truck_type")), hint: L("Used to find the truck factor. Trucks only. Add types under Master data > Truck types.", "Untuk mencari faktor truck. Khusus truck. Tambah tipe di Data master > Tipe truck."), showIf: r => ["DT", "ADT"].includes(r.asset_group) },
      { k: "contractor_code", label: L("Contractor", "Kontraktor"), type: "select", options: contractorOpts },
      { k: "has_hour_meter", label: L("Has hour meter", "Punya hour meter"), type: "check", def: true }, { k: "is_active", label: L("Active", "Aktif"), type: "check", def: true }],
    check: r => (["DT", "ADT"].includes(r.asset_group) && !r.truck_type ? [L("A truck needs a truck type, or its trips get no tonnes.", "Truck wajib punya tipe truck, kalau tidak rit-nya tidak menghasilkan ton.")] : []),
    cols: () => [txt("asset_code", L("Unit", "Unit")), txt("asset_group", L("Group", "Grup")), txt("truck_type", L("Truck type", "Tipe truck")), txt("contractor_code", L("Contractor", "Kontraktor")), yes("has_hour_meter", "HM"), act()],
  },
  locations: {
    tbl: "pd_location", title: L("Locations", "Lokasi"), hint: L("Pit, block, bench, stockpile, dump, workshop, fuel station ... A block sits under a pit, so production can be summed per pit.", "Pit, blok, bench, stockpile, dump, workshop, SPBU ... Blok berada di bawah pit sehingga produksi bisa dijumlah per pit."),
    pk: ["location_code"], extraTables: ["pd_location"],
    fields: [{ k: "location_code", label: L("Code", "Kode"), required: true, upper: true }, { k: "name", label: L("Name", "Nama"), required: true },
      { k: "kind", label: L("Kind", "Jenis"), type: "select", required: true, options: LOCATION_KINDS.map(k => ({ v: k, t: k.replace("_", " ") })) },
      { k: "parent_code", label: L("Sits under", "Berada di bawah"), type: "select", hint: L("A block under its pit.", "Blok di bawah pit-nya."), options: (r, all) => opts((all.pd_location ?? []).filter(l => l.location_code !== r.location_code), "location_code", "name") },
      { k: "is_active", label: L("Active", "Aktif"), type: "check", def: true }],
    check: r => (r.parent_code && r.parent_code === r.location_code ? [L("A location cannot sit under itself.", "Lokasi tidak bisa berada di bawah dirinya sendiri.")] : []),
    cols: () => [txt("location_code", L("Code", "Kode")), txt("name", L("Name", "Nama")), txt("kind", L("Kind", "Jenis"), { type: "enum" }), txt("parent_code", L("Under", "Di bawah")), act()],
  },
  foremen: {
    tbl: "pd_foreman", title: L("Foremen", "Foreman"), hint: L("The foreman roster. Contractors change their people, so this list is yours to edit.", "Daftar foreman. Kontraktor sering mengganti orang, jadi daftar ini bisa Anda ubah."), pk: ["id"], uuid: true, extraTables: ["pd_list_item"],
    fields: [{ k: "full_name", label: L("Full name", "Nama lengkap"), required: true }, { k: "contractor_code", label: L("Contractor", "Kontraktor"), type: "select", required: true, options: contractorOpts }, { k: "is_active", label: L("Active", "Aktif"), type: "check", def: true }],
    cols: () => [txt("full_name", L("Name", "Nama")), txt("contractor_code", L("Contractor", "Kontraktor")), act()],
  },
  operators: {
    tbl: "pd_operator", title: L("Operators", "Operator"), hint: L("Optional. A unit shift can name its operator.", "Opsional. Shift unit bisa mencatat operatornya."), pk: ["id"], uuid: true, extraTables: ["pd_list_item"],
    fields: [{ k: "full_name", label: L("Full name", "Nama lengkap"), required: true }, { k: "contractor_code", label: L("Contractor", "Kontraktor"), type: "select", options: contractorOpts }, { k: "is_active", label: L("Active", "Aktif"), type: "check", def: true }],
    cols: () => [txt("full_name", L("Name", "Nama")), txt("contractor_code", L("Contractor", "Kontraktor")), act()],
  },
  codes: {
    tbl: "pd_activity_code", title: L("Activity codes", "Kode aktivitas"), pk: ["code"],
    hint: L("What a unit can be doing. The category (E, D, B, X) drives every availability figure, so change a category with care.", "Apa yang bisa dikerjakan unit. Kategori (E, D, B, X) menentukan semua angka availability, ubah dengan hati-hati."),
    fields: [{ k: "code", label: L("Code", "Kode"), required: true, upper: true }, { k: "label", label: L("Name", "Nama"), required: true },
      { k: "category", label: L("Category", "Kategori"), type: "select", required: true, options: [{ v: "E", t: L("E · Effective", "E · Efektif") }, { v: "D", t: L("D · Delay", "D · Delay") }, { v: "B", t: L("B · Breakdown", "B · Breakdown") }, { v: "X", t: L("X · Not scheduled", "X · Tidak dijadwalkan") }] },
      { k: "delay_code", label: L("Delay category", "Kategori delay"), type: "select", required: true, showIf: r => r.category === "D", options: DELAY_CATEGORIES.map(d => ({ v: d.code, t: L(d.en, d.id) })) },
      { k: "breakdown_kind", label: L("Breakdown kind", "Jenis breakdown"), type: "select", required: true, showIf: r => r.category === "B", options: [{ v: "scheduled", t: L("Scheduled", "Terjadwal") }, { v: "unscheduled", t: L("Unscheduled", "Tidak terjadwal") }, { v: "accident", t: L("Accident", "Kecelakaan") }] },
      { k: "produces", label: L("Counts as", "Dihitung sebagai"), type: "select", def: "none", options: ["none", "load", "haul", "dump", "spread", "dig", "support", "construction"].map(v => ({ v, t: v })) },
      { k: "engine_on", label: L("Engine running", "Mesin hidup"), type: "check", hint: L("Counts toward engine hours, checked against the hour meter.", "Dihitung sebagai jam mesin, dicek dengan hour meter.") },
      { k: "needs_location", label: L("Ask for a location", "Wajib lokasi"), type: "check" }, { k: "is_active", label: L("Active", "Aktif"), type: "check", def: true }],
    cols: () => [txt("code", L("Code", "Kode")), txt("label", L("Name", "Nama")), txt("category", L("Cat.", "Kat."), { type: "enum" }), txt("delay_code", L("Delay", "Delay")), txt("produces", L("Counts as", "Sebagai")), yes("engine_on", L("Engine", "Mesin")), act()],
  },
  factors: {
    tbl: "pd_truck_factor", title: L("Truck factors", "Faktor truck"), inactive: true, pk: ["truck_type", "material_code", "valid_from"], extraTables: ["pd_list_item"],
    hint: L("Wet tonnes per trip (BCM for overburden). A new factor is a new row with a later start date, so old production never changes.", "Ton basah per rit (BCM untuk overburden). Faktor baru = baris baru dengan tanggal mulai lebih baru, sehingga produksi lama tidak berubah."),
    fields: [{ k: "truck_type", label: L("Truck type", "Tipe truck"), type: "select", required: true, options: (_r, all) => opts(listOf(all, "truck_type")) }, { k: "material_code", label: L("Material", "Material"), type: "select", required: true, options: (_r, all) => opts(listOf(all, "material")) },
      { k: "factor", label: L("Factor per trip", "Faktor per rit"), type: "number", step: "0.001", required: true }, { k: "valid_from", label: L("Valid from", "Berlaku mulai"), type: "date", required: true }],
    check: r => (r.factor != null && Number(r.factor) <= 0 ? [L("The factor must be above 0.", "Faktor harus lebih dari 0.")] : []),
    cols: () => [txt("truck_type", L("Truck type", "Tipe truck")), txt("material_code", L("Material", "Material")), num("factor", L("Factor", "Faktor")), txt("valid_from", L("Valid from", "Mulai"), { type: "date" })],
  },
  tanks: {
    tbl: "pd_fuel_tank", title: L("Fuel tanks", "Tangki BBM"), pk: ["tank_code"], extraTables: ["pd_location"],
    fields: [{ k: "tank_code", label: L("Tank code", "Kode tangki"), required: true, upper: true }, { k: "location_code", label: L("Location", "Lokasi"), type: "select", options: locOpts("fuel_station") }, { k: "capacity_l", label: L("Capacity (L)", "Kapasitas (L)"), type: "number" }, { k: "is_active", label: L("Active", "Aktif"), type: "check", def: true }],
    cols: () => [txt("tank_code", L("Tank", "Tangki")), txt("location_code", L("Location", "Lokasi")), num("capacity_l", L("Capacity (L)", "Kapasitas (L)")), act()],
  },
  opening: {
    tbl: "pd_stockpile_open", title: L("Stockpile opening balance", "Saldo awal stockpile"), inactive: true, pk: ["stockpile_code", "grade_class"], extraTables: ["pd_location"],
    hint: L("Set once per stockpile and class. Wet tonnes. The book balance starts from here.", "Isi sekali per stockpile dan kelas. Ton basah. Saldo buku mulai dari sini."),
    fields: [{ k: "stockpile_code", label: L("Stockpile", "Stockpile"), type: "select", required: true, options: locOpts("stockpile") }, { k: "grade_class", label: L("Class", "Kelas"), type: "select", required: true, options: GRADE_CLASSES.map(g => ({ v: g, t: g })) },
      { k: "as_of_date", label: L("As of date", "Per tanggal"), type: "date", required: true }, { k: "tonnes", label: L("Tonnes (wet)", "Ton (basah)"), type: "number", required: true }],
    cols: () => [txt("stockpile_code", "Stockpile"), txt("grade_class", L("Class", "Kelas")), txt("as_of_date", L("As of", "Per"), { type: "date" }), num("tonnes", L("Tonnes", "Ton"))],
  },
  spo: {
    tbl: "pd_spo", title: L("SPO setting", "Pengaturan SPO"), inactive: true, pk: ["contractor_code"], extraTables: ["pd_list_item"],
    hint: L("Planned working pattern per contractor. It gives MOHH and planned EWH for the calendar.", "Pola kerja rencana per kontraktor. Menghasilkan MOHH dan EWH rencana untuk kalender."),
    fields: [{ k: "contractor_code", label: L("Contractor", "Kontraktor"), type: "select", required: true, options: contractorOpts },
      { k: "shifts_per_day", label: L("Shifts per day", "Shift per hari"), type: "number", required: true, step: "0.5" }, { k: "hours_per_shift", label: L("Hours per shift", "Jam per shift"), type: "number", required: true, step: "0.25" },
      { k: "breakdown_hours", label: L("Planned breakdown (h/day)", "Breakdown rencana (jam/hari)"), type: "number", def: 0, step: "0.25" }, { k: "slippery_factor", label: L("Slippery factor", "Faktor licin"), type: "number", def: 0, step: "0.01", hint: L("Slippery hours = rain hours x this factor.", "Jam licin = jam hujan x faktor ini.") }],
    check: r => (r.hours_per_shift > 24 ? [L("Hours per shift cannot be above 24.", "Jam per shift tidak boleh lebih dari 24.")] : []),
    cols: () => [txt("contractor_code", L("Contractor", "Kontraktor")), num("shifts_per_day", L("Shifts/day", "Shift/hari")), num("hours_per_shift", L("Hours/shift", "Jam/shift")), num("breakdown_hours", L("Plan BD h", "BD rencana")), num("slippery_factor", L("Slippery", "Licin"))],
  },
  spoDelay: {
    tbl: "pd_spo_delay", title: L("SPO delays (minutes per shift)", "Delay SPO (menit per shift)"), inactive: true, pk: ["contractor_code", "delay_code"], extraTables: ["pd_list_item"],
    fields: [{ k: "contractor_code", label: L("Contractor", "Kontraktor"), type: "select", required: true, options: contractorOpts }, { k: "delay_code", label: L("Delay category", "Kategori delay"), type: "select", required: true, options: DELAY_CATEGORIES.map(d => ({ v: d.code, t: L(d.en, d.id) })) }, { k: "minutes", label: L("Minutes per shift", "Menit per shift"), type: "number", required: true }],
    cols: () => [txt("contractor_code", L("Contractor", "Kontraktor")), txt("delay_code", L("Delay", "Delay")), num("minutes", L("Minutes", "Menit"))],
  },
  calendar: {
    tbl: "pd_calendar", title: L("Calendar", "Kalender"), inactive: true, pk: ["contractor_code", "work_date"], extraTables: ["pd_list_item"],
    hint: L("Per contractor and date: day off, rain and other lost hours. The planned working hours (EWH) come from this and the SPO.", "Per kontraktor dan tanggal: hari libur, hujan dan jam hilang lain. Jam kerja rencana (EWH) dihitung dari ini dan SPO."),
    fields: [{ k: "contractor_code", label: L("Contractor", "Kontraktor"), type: "select", required: true, options: contractorOpts }, { k: "work_date", label: L("Date", "Tanggal"), type: "date", required: true },
      { k: "day_off", label: L("Day off", "Hari libur"), type: "check" }, { k: "rain_hour", label: L("Rain (h)", "Hujan (jam)"), type: "number", def: 0, step: "0.25" },
      { k: "survey_gc_hour", label: L("Survey / GC (h)", "Survey / GC (jam)"), type: "number", def: 0, step: "0.25" }, { k: "break_fasting_hour", label: L("Break fasting (h)", "Buka puasa (jam)"), type: "number", def: 0, step: "0.25" }, { k: "others_hour", label: L("Others (h)", "Lainnya (jam)"), type: "number", def: 0, step: "0.25" }],
    check: r => (r.rain_hour > 24 ? [L("Rain hours cannot be above 24.", "Jam hujan tidak boleh lebih dari 24.")] : []),
    cols: () => [txt("contractor_code", L("Contractor", "Kontraktor")), txt("work_date", L("Date", "Tanggal"), { type: "date" }), yes("day_off", L("Day off", "Libur")), num("rain_hour", L("Rain h", "Hujan")), num("survey_gc_hour", "Survey/GC"), num("break_fasting_hour", L("Fasting", "Buka puasa")), num("others_hour", L("Others", "Lainnya"))],
  },
  plan: {
    tbl: "pd_plan", title: L("Production plan", "Rencana produksi"), inactive: true, pk: ["contractor_code", "work_date", "kind", "pit_code"], extraTables: ["pd_list_item", "pd_location"],
    hint: L("Daily plan per contractor. Overburden in BCM, everything else in wet tonnes. Leave the pit empty when the plan is not split by pit.", "Rencana harian per kontraktor. Overburden dalam BCM, lainnya ton basah. Kosongkan pit bila rencana tidak dibagi per pit."),
    fields: [{ k: "contractor_code", label: L("Contractor", "Kontraktor"), type: "select", required: true, options: contractorOpts }, { k: "work_date", label: L("Date", "Tanggal"), type: "date", required: true },
      { k: "kind", label: L("Kind", "Jenis"), type: "select", required: true, options: PLAN_KINDS.map(k => ({ v: k, t: k === "ob" ? "OB (BCM)" : k.toUpperCase() })) },
      { k: "pit_code", label: "Pit", type: "select", keepEmpty: true, def: "", options: locOpts("pit") }, { k: "plan_value", label: L("Plan", "Rencana"), type: "number", required: true }],
    cols: () => [txt("contractor_code", L("Contractor", "Kontraktor")), txt("work_date", L("Date", "Tanggal"), { type: "date" }), txt("kind", L("Kind", "Jenis"), { type: "enum" }), txt("pit_code", "Pit"), num("plan_value", L("Plan", "Rencana"))],
  },
};

// Same layout as Exploration Settings: one card with the main pills, a second card for "Others".
const TOP = ["contractor", "foremen", "locations", "truck_type", "assets", "others"];
const OTHERS = ["operators", "shift", "material", "asset_group", "codes", "factors", "tanks", "opening", "spo", "spoDelay", "calendar", "plan", "hazard_category", "mp_role", "work_category", "rules"];

export function Pills({ items, cur, on, label }: { items: [string, string][]; cur: string; on: (k: string) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={label}>
      {items.map(([k, l]) => <button key={k} role="tab" data-s={k} aria-selected={k === cur} onClick={() => on(k)} className={cn("h-8 rounded-full border px-3 text-sm transition-colors", k === cur ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent")}>{l}</button>)}
    </div>
  );
}

/** Tolerances and shift times. Stored as key/value settings of the site. */
function RulesEditor({ info }: { info: PInfo }) {
  const toast = useToast();
  const { rows: settings } = useRows<any>("pd_setting");
  const { rows: shifts } = useRows<any>("pd_list_item", (r: any) => r.list_key === "shift" && r.is_active);
  const [v, setV] = useState<Record<string, string>>({});
  useEffect(() => setV(Object.fromEntries(settings.map((s: any) => [s.key, s.value]))), [settings]);
  const set = (k: string, x: string) => setV(o => ({ ...o, [k]: x }));
  const keys = [
    { k: "hm_tolerance_pct", label: L("Hour meter tolerance (%)", "Toleransi hour meter (%)"), hint: L("Hour meter against logged engine hours.", "Hour meter dibanding jam mesin tercatat.") },
    { k: "coverage_tolerance_pct", label: L("Unlogged time tolerance (%)", "Toleransi waktu tak tercatat (%)"), hint: L("Part of the shift with no activity logged.", "Bagian shift tanpa aktivitas tercatat.") },
    { k: "survey_tolerance_pct", label: L("Stockpile survey tolerance (%)", "Toleransi survey stockpile (%)"), hint: L("Survey against book balance.", "Survey dibanding saldo buku.") },
    { k: "fuel_tank_tolerance_pct", label: L("Fuel tank dip tolerance (%)", "Toleransi dip tangki BBM (%)"), hint: L("Dip against book stock (last dip + receipts - issues). Starting value 2 is a placeholder.", "Dip dibanding stok buku (dip terakhir + terima - keluar). Nilai awal 2 hanya contoh.") },
    { k: "first_day_of_week", label: L("First day of week (0 = Sunday ... 6 = Saturday)", "Hari pertama minggu (0 = Minggu ... 6 = Sabtu)") },
    { k: "default_shift_hours", label: L("Default shift length (h)", "Lama shift default (jam)") },
    { k: "pa_target_pct", label: L("PA target (%)", "Target PA (%)"), hint: L("A figure below its target shows red. Starting values are placeholders: set them from the contractor contract or company KPI.", "Angka di bawah target tampil merah. Nilai awal hanya contoh: isi dari kontrak kontraktor atau KPI perusahaan.") },
    { k: "ma_target_pct", label: L("MA target (%)", "Target MA (%)") },
    { k: "ua_target_pct", label: L("UA target (%)", "Target UA (%)") },
    { k: "eu_target_pct", label: L("EU target (%)", "Target EU (%)") },
    { k: "gc_min_increments", label: L("Sample: minimum increments", "Sampel: increment minimum"), hint: L("A sample with fewer increments warns (sampling plan). Starting value 10 is a placeholder.", "Sampel dengan increment lebih sedikit diberi peringatan (rencana sampling). Nilai awal 10 hanya contoh.") },
    { k: "assay_wait_days", label: L("Assay waiting limit (days)", "Batas tunggu assay (hari)"), hint: L("A sample waiting longer for its assay is flagged.", "Sampel yang menunggu assay lebih lama diberi tanda.") },
  ];
  async function save() {
    const { D } = await prod();
    const items: { tbl: string; rec: any }[] = [];
    for (const [k, val] of Object.entries(v)) {
      if (val === "" || val == null) continue;
      if (k.endsWith("_start") && !/^\d{2}:\d{2}$/.test(val)) { toast(L("Use HH:MM for start times.", "Gunakan HH:MM untuk jam mulai."), "err"); return; }
      if (!k.endsWith("_start") && (isNaN(Number(val)) || Number(val) < 0)) { toast(L(`${k} must be a number.`, `${k} harus angka.`), "err"); return; }
      if (settings.find((s: any) => s.key === k)?.value !== val) items.push({ tbl: "pd_setting", rec: { key: k, value: val } });
    }
    if (items.length) await D.saveBatch(items);
    dataChanged(); toast(L("Saved on this device", "Tersimpan di perangkat"));
  }
  if (!info.can_admin) return <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("Only a site admin can change settings.", "Hanya site admin yang bisa mengubah pengaturan.")}</div>;
  return (
    <Card>
      <CardTitle>{L("Rules for this site", "Aturan untuk site ini")}</CardTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {keys.map(f => <Field key={f.k} label={f.label} hint={f.hint}><Input type="number" value={v[f.k] ?? ""} onChange={e => set(f.k, e.target.value)} /></Field>)}
      </div>
      <fieldset className="flex flex-col gap-3 rounded-lg border p-3"><legend className="px-1 text-sm font-semibold text-brand">{L("Shift times", "Jam shift")}</legend>
        <p className="text-xs text-muted-foreground">{L("Start time and length of each shift. The forms use them as defaults. Times follow the time zone of the phone.", "Jam mulai dan lama tiap shift. Form memakainya sebagai default. Jam mengikuti zona waktu HP.")}</p>
        {shifts.map((s: any) => (
          <div key={s.code} className="grid grid-cols-3 items-end gap-3">
            <div className="pb-2 font-mono text-sm font-semibold">{s.code}</div>
            <Field label={L("Start (HH:MM)", "Mulai (HH:MM)")}><Input type="time" value={v[`shift_${s.code}_start`] ?? ""} onChange={e => set(`shift_${s.code}_start`, e.target.value)} /></Field>
            <Field label={L("Hours", "Jam")}><Input type="number" step="0.25" value={v[`shift_${s.code}_hours`] ?? ""} onChange={e => set(`shift_${s.code}_hours`, e.target.value)} /></Field>
          </div>
        ))}
      </fieldset>
      <button type="button" onClick={save} className="inline-flex h-[var(--control-h-lg)] items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{L("Save", "Simpan")}</button>
    </Card>
  );
}

const mem = (k: string, d: string, ok: string[]) => { try { const v = localStorage.getItem(k); return v && ok.includes(v) ? v : d; } catch { return d; } };
const remember = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch {} };

export function SettingsView({ info }: { info: PInfo }) {
  const [top, setTop] = useState(() => mem("prod_set_top", "contractor", TOP));
  const [other, setOther] = useState(() => mem("prod_set_other", "operators", OTHERS));
  const names: Record<string, string> = useMemo(() => ({ ...Object.fromEntries(Object.entries(DEFS).map(([k, d]) => [k, d.title])), rules: L("Rules", "Aturan"), others: L("Others", "Lainnya") }), []);
  const item = top === "others" ? other : top;
  const pickTop = (k: string) => { setTop(k); remember("prod_set_top", k); };
  const pickOther = (k: string) => { setOther(k); remember("prod_set_other", k); };
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2"><CardTitle>{L("Settings", "Pengaturan")}</CardTitle>
          <span className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium", info.can_admin ? "border-[var(--success-border)] bg-[var(--success-bg)] text-success" : "text-muted-foreground")}>{info.can_admin ? L("can edit", "bisa edit") : L("view only", "hanya lihat")}</span></div>
        <p className="text-sm text-muted-foreground">{L("The lists, units and rules this site uses in the production forms.", "Daftar, unit, dan aturan yang dipakai site ini di form produksi.")}</p>
        <Pills items={TOP.map(k => [k, names[k]])} cur={top} on={pickTop} label={L("Settings sections", "Bagian pengaturan")} />
      </Card>
      {top === "others" && (
        <Card><Pills items={OTHERS.map(k => [k, names[k]])} cur={other} on={pickOther} label={L("Other settings", "Pengaturan lain")} /></Card>
      )}
      {item === "rules" ? <RulesEditor info={info} /> : <MasterEditor key={item} def={DEFS[item]} info={info} />}
    </div>
  );
}

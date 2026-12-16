"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select, Textarea } from "../ui/input";
import { Field, Msgs, today, txt } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { az, atShiftTime, dataChanged, fmtH, hhmm, prod, useRows, canPForm, type PInfo } from "@/lib/prod-boot";
import { GRADE_CLASSES } from "@/lib/prod/defs.js";
import { editable, statusLabel } from "./unit-form";

// F03 Trips: one row per trip. The truck factor is copied into the row at save, so a later factor change never rewrites old production.
type F = { work_date: string; truck_shift_id: string; loader_shift_id: string; source_location: string; dest_location: string; material_code: string; grade_class: string; trips: string; time: string; time_last: string; moisture: string; remark: string; edit_reason: string };
const ORE = ["limonite", "saprolite"];
const sticky = { date: "", truck: "", loader: "", from: "", to: "", material: "", cls: "" };   // survives tab switches: the foreman repeats the same route all day
const nowHm = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const isTruck = (a: any) => !!a && ["DT", "ADT"].includes(a.asset_group);

export function TripForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const toast = useToast(), ask = useConfirm();
  const { rows: shifts } = useRows<any>("ev_unit_shift", (s: any) => !s.is_deleted);
  const { rows: segs } = useRows<any>("ev_activity", (s: any) => !s.is_deleted);
  const { rows: trips } = useRows<any>("ev_trip", (t: any) => !t.is_deleted);
  const { rows: assets } = useRows<any>("pd_asset");
  const { rows: locs0 } = useRows<any>("pd_location", (l: any) => l.is_active !== false);
  const { rows: factors } = useRows<any>("pd_truck_factor", (f: any) => f.is_active !== false);
  const { rows: codes } = useRows<any>("pd_activity_code");
  const { rows: foremen } = useRows<any>("pd_foreman");
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const [rec, setRec] = useState<any | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [warns, setWarns] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);   // warnings stay visible after a save, so the foreman reads them
  const blank = (date: string): F => ({ work_date: date, truck_shift_id: sticky.truck, loader_shift_id: sticky.loader, source_location: sticky.from, dest_location: sticky.to, material_code: sticky.material, grade_class: sticky.cls, trips: "1", time: date === today() ? nowHm() : "", time_last: "", moisture: "", remark: "", edit_reason: "" });
  const [f, setF] = useState<F>(() => blank(sticky.date || today()));
  const set = <K extends keyof F>(k: K, v: F[K]) => setF(p => ({ ...p, [k]: v }));
  const isEdit = !!rec;

  const assetOf = (code: string) => assets.find((a: any) => a.asset_code === code);
  const locs = useMemo(() => az(locs0, (l: any) => `${l.location_code} ${l.name ?? ""}`), [locs0]);
  const materials = az(lists.filter((l: any) => l.list_key === "material"), (l: any) => l.label || l.code);
  const fname = (id: string) => foremen.find((x: any) => x.id === id)?.full_name ?? "";
  const dayShifts = useMemo(() => shifts.filter((s: any) => s.work_date === f.work_date), [shifts, f.work_date]);
  const truckShifts = useMemo(() => az(dayShifts.filter((s: any) => isTruck(assetOf(s.asset_code))), (s: any) => `${s.shift_code} ${s.asset_code}`), [dayShifts, assets]); // eslint-disable-line react-hooks/exhaustive-deps
  const truckShift = shifts.find((s: any) => s.id === f.truck_shift_id) ?? null;
  const loaderShifts = useMemo(() => az(dayShifts.filter((s: any) => !isTruck(assetOf(s.asset_code)) && (!truckShift || s.shift_code === truckShift.shift_code)), (s: any) => s.asset_code), [dayShifts, truckShift, assets]); // eslint-disable-line react-hooks/exhaustive-deps
  const truck = truckShift ? assetOf(truckShift.asset_code) : null;
  const factor = C && truck && f.material_code ? C.factorFor(factors, truck.truck_type, f.material_code, f.work_date) : null;
  const n = Math.floor(Number(f.trips));
  const qty = factor != null && n > 0 ? Math.round(n * factor * 1000) / 1000 : null;
  const unit = f.material_code === "overburden" ? "BCM" : "t";
  const isOre = ORE.includes(f.material_code);

  // a new date or a changed truck/material clears what no longer fits
  useEffect(() => {
    if (isEdit) return;
    if (f.truck_shift_id && !truckShifts.some((s: any) => s.id === f.truck_shift_id)) setF(p => ({ ...p, truck_shift_id: "", loader_shift_id: "" }));
  }, [f.work_date, truckShifts.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function build(): any {
    const sh = truckShift;
    const first = sh && f.time ? atShiftTime(sh.shift_start, f.time) : null;
    const last = sh && n > 1 && f.time_last ? atShiftTime(sh.shift_start, f.time_last) : first;
    const mo = f.moisture.trim() === "" ? null : Number(f.moisture);
    return {
      ...(rec ?? { id: crypto.randomUUID(), client_id: crypto.randomUUID(), is_deleted: false, created_at: new Date().toISOString(), status: "draft" }),
      work_date: sh?.work_date ?? f.work_date, shift_code: sh?.shift_code ?? "", contractor_code: sh?.contractor_code ?? "", foreman_id: sh?.foreman_id ?? "",
      truck_shift_id: f.truck_shift_id, loader_shift_id: f.loader_shift_id || null, source_location: f.source_location, dest_location: f.dest_location,
      material_code: f.material_code, grade_class: isOre ? f.grade_class || null : null, trips: n, first_at: first, last_at: last,
      factor_used: rec && rec.factor_used != null && rec.material_code === f.material_code && rec.truck_shift_id === f.truck_shift_id ? rec.factor_used : factor,
      qty: null as number | null, moisture_pct: mo, remark: txt(f.remark), edit_reason: txt(f.edit_reason), device_time: new Date().toISOString(),
    };
  }
  function check(r: any): { e: string[]; w: string[] } {
    const e: string[] = [], w: string[] = [];
    if (!truckShift) e.push(L("Pick the truck. It must have a unit shift for this date (F01).", "Pilih truck. Truck harus punya shift unit di tanggal ini (F01)."));
    if (!f.source_location) e.push(L("Pick where the load came from.", "Pilih lokasi asal muatan."));
    if (!f.dest_location) e.push(L("Pick where the load went.", "Pilih lokasi tujuan muatan."));
    if (f.source_location && f.source_location === f.dest_location) e.push(L("From and To cannot be the same place.", "Asal dan tujuan tidak boleh sama."));
    if (!f.material_code) e.push(L("Pick the material.", "Pilih material."));
    if (isOre && !f.grade_class) e.push(L("Ore needs a grade class.", "Ore wajib punya kelas kadar."));
    if (!(n >= 1) || n !== Number(f.trips)) e.push(L("Trips must be a whole number, 1 or more.", "Rit harus bilangan bulat, minimal 1."));
    else if (n > 200) e.push(L("More than 200 trips in one row. Check the number.", "Lebih dari 200 rit dalam satu baris. Cek angkanya."));
    if (f.moisture.trim() !== "" && !(Number(f.moisture) >= 0 && Number(f.moisture) < 100)) e.push(L("Moisture must be from 0 to under 100.", "Kadar air harus 0 sampai di bawah 100."));
    if (truckShift && truck && f.material_code && factor == null && !(rec && rec.factor_used != null)) e.push(L(`No truck factor for type "${truck.truck_type ?? "?"}" and material "${f.material_code}". A site admin adds it under Settings > Others > Truck factors.`, `Tidak ada faktor truck untuk tipe "${truck.truck_type ?? "?"}" dan material "${f.material_code}". Site admin menambahkannya di Pengaturan > Lainnya > Faktor truck.`));
    if (truckShift && truck && !truck.truck_type) e.push(L("This truck has no truck type. A site admin sets it under Settings > Units.", "Truck ini belum punya tipe. Site admin mengisinya di Pengaturan > Unit."));
    if (loaderShifts.length && f.loader_shift_id && !loaderShifts.some((s: any) => s.id === f.loader_shift_id)) e.push(L("The loader is not on the same date and shift as the truck.", "Loader tidak ada di tanggal dan shift yang sama dengan truck."));
    if (rec && rec.status !== "draft" && rec.status !== "returned" && !r.edit_reason) e.push(L("A change after submit needs a reason.", "Perubahan setelah kirim perlu alasan."));
    if (!e.length && truckShift && C) {
      if (r.first_at && (new Date(r.first_at) < new Date(truckShift.shift_start) || new Date(r.first_at) > new Date(truckShift.shift_end))) w.push(L("The trip time is outside the truck's shift.", "Jam rit di luar shift truck."));
      if (r.first_at && r.last_at && new Date(r.last_at) < new Date(r.first_at)) e.push(L("Last trip time is before the first.", "Jam rit terakhir sebelum jam rit pertama."));
      const g = C.checkTripVsLog(r, segs.filter((s: any) => s.unit_shift_id === truckShift.id), codes);
      if (g.logged_haul_h === 0) w.push(L("This truck has no hauling time in its time log (F02) yet.", "Truck ini belum punya waktu hauling di log waktu (F02)."));
      else if (g.breakdown_overlaps > 0) w.push(L("The trip time overlaps a breakdown in the truck's time log.", "Jam rit tumpang tindih dengan breakdown di log waktu truck."));
    }
    return { e, w };
  }
  async function save() {
    const r = build();
    const { e, w } = check(r);
    setErrors(e); setWarns(w);
    if (e.length) return;
    r.qty = C?.tripQty(r.trips, r.factor_used) ?? null;
    const { D } = await prod();
    await D.saveRecord("ev_trip", r);
    Object.assign(sticky, { date: r.work_date, truck: r.truck_shift_id, loader: r.loader_shift_id ?? "", from: r.source_location, to: r.dest_location, material: r.material_code, cls: r.grade_class ?? "" });
    dataChanged();
    const q = r.qty != null ? `, ${fmtH(r.qty)} ${r.material_code === "overburden" ? "BCM" : "t"}` : "";
    if (w.length) toast(L(`Saved, but check this: ${w[0]}`, `Tersimpan, tetapi periksa ini: ${w[0]}`), "warn");
    else toast(L(`Saved on this device: ${r.trips} trip${r.trips > 1 ? "s" : ""}${q}`, `Tersimpan di perangkat: ${r.trips} rit${q}`));
    reset(r.work_date, w);
    // the warning sits below the form: off screen on a phone, so bring it into view
    if (w.length) requestAnimationFrame(() => document.getElementById("trip-warn")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  function reset(date = f.work_date, keepWarns: string[] = []) { setRec(null); setF(blank(date)); setErrors([]); setWarns(keepWarns); setSaved(keepWarns.length > 0); }
  async function remove() {
    if (!rec || !await ask(L("Delete this trip row?", "Hapus baris rit ini?"), { title: L("Delete data?", "Hapus data?"), ok: L("Delete", "Hapus"), danger: true })) return;
    const { D } = await prod();
    await D.saveRecord("ev_trip", { ...rec, is_deleted: true });
    dataChanged(); toast(L("Deleted", "Dihapus")); reset();
  }
  const load = (r: any) => {
    setRec(r); setErrors([]); setWarns([]);
    setF({ work_date: r.work_date, truck_shift_id: r.truck_shift_id, loader_shift_id: r.loader_shift_id ?? "", source_location: r.source_location, dest_location: r.dest_location, material_code: r.material_code, grade_class: r.grade_class ?? "", trips: String(r.trips), time: hhmm(r.first_at), time_last: r.trips > 1 ? hhmm(r.last_at) : "", moisture: r.moisture_pct != null ? String(r.moisture_pct) : "", remark: r.remark ?? "", edit_reason: "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // the day at a glance
  const pitOf = (code: string) => { const l = locs0.find((x: any) => x.location_code === code); return l?.kind === "pit" ? l.location_code : l?.parent_code ?? ""; };
  const dayTrips = useMemo(() => trips.filter((t: any) => t.work_date === f.work_date), [trips, f.work_date]);
  const prodDay = useMemo(() => (C ? C.productionDay(dayTrips.map((t: any) => ({ ...t, qty: t.qty ?? C.tripQty(t.trips, t.factor_used) })), pitOf) : []), [C, dayTrips, locs0]); // eslint-disable-line react-hooks/exhaustive-deps
  const truckToday = truckShift ? dayTrips.filter((t: any) => t.truck_shift_id === truckShift.id) : [];
  const truckToday_n = truckToday.reduce((a: number, t: any) => a + t.trips, 0);
  const truckToday_q = truckToday.reduce((a: number, t: any) => a + (t.qty ?? 0), 0);

  const lname = (c: string) => { const l = locs0.find((x: any) => x.location_code === c); return l ? l.location_code : c; };
  const sname = (id: string) => { const s = shifts.find((x: any) => x.id === id); return s ? s.asset_code : ""; };
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "time", label: L("Time", "Jam"), type: "text", get: r => r.first_at ?? "", show: r => hhmm(r.first_at) || "–" },
    { k: "truck", label: "Truck", type: "text", get: r => sname(r.truck_shift_id) },
    { k: "loader", label: "Loader", type: "text", get: r => sname(r.loader_shift_id) },
    { k: "from", label: L("From", "Asal"), type: "text", get: r => lname(r.source_location) },
    { k: "to", label: L("To", "Tujuan"), type: "text", get: r => lname(r.dest_location) },
    { k: "material", label: "Material", type: "enum", get: r => r.material_code },
    { k: "cls", label: L("Class", "Kelas"), type: "enum", get: r => r.grade_class ?? "" },
    { k: "trips", label: L("Trips", "Rit"), type: "num", get: r => r.trips },
    { k: "qty", label: L("Qty", "Jumlah"), type: "num", get: r => r.qty, show: r => (r.qty != null ? fmtH(r.qty) : "–") },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  // admin: apply the factor that is valid today for each trip's date to old trips (after the factor table was corrected)
  const [rcFrom, setRcFrom] = useState(""), [rcTo, setRcTo] = useState("");
  async function recalc() {
    const a = rcFrom || f.work_date, b = rcTo || a;
    const rows = trips.filter((t: any) => t.work_date >= a && t.work_date <= b);
    const changes: any[] = [];
    for (const t of rows) {
      const sh = shifts.find((x: any) => x.id === t.truck_shift_id), tr = sh ? assetOf(sh.asset_code) : null;
      const nf = tr?.truck_type && C ? C.factorFor(factors, tr.truck_type, t.material_code, t.work_date) : null;
      if (nf != null && Number(nf) !== Number(t.factor_used)) changes.push({ tbl: "ev_trip", rec: { ...t, factor_used: nf, qty: C.tripQty(t.trips, nf), edit_reason: L("Factor recalculation", "Hitung ulang faktor") } });
    }
    if (!changes.length) { toast(L(`${rows.length} trips checked: all already use the current factor.`, `${rows.length} rit dicek: semuanya sudah memakai faktor terkini.`)); return; }
    if (!await ask(L(`Change the factor on ${changes.length} of ${rows.length} trips from ${a} to ${b}? Quantities will change.`, `Ubah faktor pada ${changes.length} dari ${rows.length} rit tanggal ${a} s/d ${b}? Jumlah akan berubah.`), { title: L("Recalculate trips?", "Hitung ulang rit?"), ok: L("Recalculate", "Hitung ulang"), danger: true })) return;
    const { D } = await prod();
    await D.saveBatch(changes);
    dataChanged(); toast(L(`${changes.length} trips recalculated`, `${changes.length} rit dihitung ulang`));
  }

  const canEditNow = editable(info, rec), dis = isEdit && !canEditNow;
  const noShift = !truckShifts.length;

  return (
    <div className="enter flex flex-col gap-5">
      <form onSubmit={e => { e.preventDefault(); save(); }} autoComplete="off" id="f-trip">
        <Card>
          <CardTitle>{isEdit ? L("Edit", "Ubah") : L("New", "Baru")} · {L("Trip", "Ritase")}</CardTitle>
          <fieldset disabled={dis} className="flex min-w-0 flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={e => { set("work_date", e.target.value); sticky.date = e.target.value; }} /></Field>
              <Field label="Truck" className="col-span-2">
                <Select name="truck_shift_id" required value={f.truck_shift_id} onChange={e => { set("truck_shift_id", e.target.value); set("loader_shift_id", ""); }}>
                  <option value="">{L("Select", "Pilih")}</option>
                  {truckShifts.map((s: any) => <option key={s.id} value={s.id}>{s.asset_code} · {s.shift_code} · {fname(s.foreman_id)}</option>)}
                </Select>
              </Field>
              <Field label={L("Loader (optional)", "Loader (opsional)")}>
                <Select name="loader_shift_id" value={f.loader_shift_id} onChange={e => set("loader_shift_id", e.target.value)}>
                  <option value="">–</option>
                  {loaderShifts.map((s: any) => <option key={s.id} value={s.id}>{s.asset_code} · {s.shift_code}</option>)}
                </Select>
              </Field>
            </div>
            {noShift && <div className="text-sm text-muted-foreground">{L("No truck has a unit shift on this date.", "Belum ada truck dengan shift unit di tanggal ini.")} <button type="button" className="font-medium underline" onClick={() => go("unit")}>{L("Create one in Unit shift", "Buat di Shift unit")}</button></div>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("From", "Asal")}><Select name="source_location" required value={f.source_location} onChange={e => set("source_location", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{locs.map((l: any) => <option key={l.location_code} value={l.location_code} disabled={l.location_code === f.dest_location}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}</Select></Field>
              <Field label={L("To", "Tujuan")}><Select name="dest_location" required value={f.dest_location} onChange={e => set("dest_location", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{locs.map((l: any) => <option key={l.location_code} value={l.location_code} disabled={l.location_code === f.source_location}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}</Select></Field>
              <Field label="Material"><Select name="material_code" required value={f.material_code} onChange={e => setF(p => ({ ...p, material_code: e.target.value, grade_class: ORE.includes(e.target.value) ? p.grade_class : "" }))}><option value="">{L("Select", "Pilih")}</option>{materials.map((m: any) => <option key={m.code} value={m.code}>{m.label || m.code}</option>)}</Select></Field>
              {isOre && <Field label={L("Grade class", "Kelas kadar")}><Select name="grade_class" required value={f.grade_class} onChange={e => set("grade_class", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{(GRADE_CLASSES as string[]).map(c => <option key={c} value={c}>{c}</option>)}</Select></Field>}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Trips", "Rit")} hint={L("1 for one trip. More only if you add them later.", "1 untuk satu rit. Lebih hanya jika dicatat belakangan.")}><Input name="trips" type="number" min="1" step="1" inputMode="numeric" required value={f.trips} onChange={e => set("trips", e.target.value)} /></Field>
              <Field label={n > 1 ? L("First trip time", "Jam rit pertama") : L("Time", "Jam")}><Input name="time" type="time" value={f.time} onChange={e => set("time", e.target.value)} /></Field>
              {n > 1 && <Field label={L("Last trip time", "Jam rit terakhir")}><Input name="time_last" type="time" value={f.time_last} onChange={e => set("time_last", e.target.value)} /></Field>}
              <Field label={L("Moisture % (optional)", "Kadar air % (opsional)")}><Input name="moisture" type="number" step="0.1" min="0" max="99.9" inputMode="decimal" value={f.moisture} onChange={e => set("moisture", e.target.value)} /></Field>
            </div>
            <div id="trip-live" className="grid grid-cols-3 gap-2" aria-live="polite">
              <div className="rounded-lg border bg-card px-3 py-2"><div className="text-xs text-muted-foreground">{L("Truck type", "Tipe truck")}</div><div className="text-lg font-semibold">{truck?.truck_type ?? "–"}</div></div>
              <div className="rounded-lg border bg-card px-3 py-2"><div className="text-xs text-muted-foreground">{L("Factor per trip", "Faktor per rit")}</div><div className="text-lg font-semibold tabular-nums">{factor != null ? fmtH(factor) : "–"}</div></div>
              <div className="rounded-lg border bg-card px-3 py-2"><div className="text-xs text-muted-foreground">{L("This entry", "Entri ini")}</div><div className="text-lg font-semibold tabular-nums">{qty != null ? `${fmtH(qty)} ${unit}` : "–"}</div></div>
            </div>
            {truckShift && <div className="text-sm text-muted-foreground">{L(`${truckShift.asset_code} today: ${truckToday_n} trips, ${fmtH(Math.round(truckToday_q * 100) / 100)} (mixed units)`, `${truckShift.asset_code} hari ini: ${truckToday_n} rit, ${fmtH(Math.round(truckToday_q * 100) / 100)} (satuan campur)`)}</div>}
            <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={e => set("remark", e.target.value)} /></Field>
            {isEdit && rec.status !== "draft" && rec.status !== "returned" && <Field label={L("Reason for the change *", "Alasan perubahan *")}><Input name="edit_reason" value={f.edit_reason} onChange={e => set("edit_reason", e.target.value)} /></Field>}
          </fieldset>
          {dis && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("This record is already submitted. Ask your supervisor to return it before you change it.", "Catatan ini sudah dikirim. Minta atasan mengembalikannya sebelum diubah.")}</div>}
          {saved && warns.length > 0 && <div id="trip-warn" className="text-sm font-medium text-warning">{L("Saved, but check this:", "Tersimpan, tetapi periksa ini:")}</div>}
          <Msgs errors={errors} warns={warns} />
          {!dis && (
            <div className="flex flex-wrap gap-3">
              <button type="submit" id="b-save" className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{isEdit ? L("Save", "Simpan") : L("Add trip", "Tambah rit")}</button>
              {isEdit && <button type="button" onClick={() => reset()} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{L("Cancel", "Batal")}</button>}
              {isEdit && <button type="button" onClick={remove} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md bg-destructive px-5 text-base font-medium text-destructive-foreground">{L("Delete", "Hapus")}</button>}
            </div>
          )}
        </Card>
      </form>

      {prodDay.length > 0 && (
        <Card>
          <CardTitle>{L("Production this date", "Produksi tanggal ini")}</CardTitle>
          <div className="overflow-x-auto"><table id="prod-day" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">Pit</th><th className="pr-3">Material</th><th className="pr-3">{L("Class", "Kelas")}</th><th className="pr-3 text-right">{L("Trips", "Rit")}</th><th className="text-right">{L("Qty", "Jumlah")}</th></tr></thead>
            <tbody>{prodDay.map((r: any, i: number) => <tr key={i} className="border-t"><td className="py-1 pr-3">{r.pit_code || "–"}</td><td className="pr-3">{r.material_code}</td><td className="pr-3">{r.grade_class || "–"}</td><td className="pr-3 text-right tabular-nums">{r.trips}</td><td className="text-right tabular-nums">{fmtH(r.qty)} {r.material_code === "overburden" ? "BCM" : "t"}</td></tr>)}</tbody>
          </table></div>
        </Card>
      )}

      {info.can_admin && (
        <Card>
          <CardTitle>{L("Recalculate old trips (admin)", "Hitung ulang rit lama (admin)")}</CardTitle>
          <p className="text-sm text-muted-foreground">{L("Old trips keep the factor they had when saved. To move them to a new factor: add or correct the factor under Settings > Others > Truck factors with a Valid from date on or before the oldest trip, then press Recalculate for the dates you want. Each changed row records the reason.", "Rit lama tetap memakai faktor saat disimpan. Untuk memindahkannya ke faktor baru: tambah atau koreksi faktor di Pengaturan > Lainnya > Faktor truck dengan tanggal Berlaku mulai pada atau sebelum rit tertua, lalu tekan Hitung ulang untuk tanggal yang diinginkan. Setiap baris yang berubah mencatat alasannya.")}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label={L("From date", "Dari tanggal")}><Input name="rc_from" type="date" value={rcFrom || f.work_date} onChange={e => setRcFrom(e.target.value)} /></Field>
            <Field label={L("To date", "Sampai tanggal")}><Input name="rc_to" type="date" value={rcTo || rcFrom || f.work_date} onChange={e => setRcTo(e.target.value)} /></Field>
            <button type="button" id="b-recalc" onClick={recalc} className="inline-flex h-[var(--control-h-lg)] items-center justify-center self-end rounded-md border border-input bg-card px-5 text-base font-medium">{L("Recalculate", "Hitung ulang")}</button>
          </div>
        </Card>
      )}

      <RecordList id="f:ev_trip" title={L("Trip records", "Data ritase")} rows={trips} cols={cols} sort={{ k: "time", dir: -1 }}
        onOpen={r => load(r)} canOpen={() => canPForm(info, "trips")} />
    </div>
  );
}

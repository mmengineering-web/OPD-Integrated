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
import { az, atShiftTime, dataChanged, fmtH, hhmm, prod, toIso, useRows, canPForm, type PInfo } from "@/lib/prod-boot";
import { editable, statusLabel } from "./unit-form";

// F05 Weather. Rain and slippery are not typed here: they come from the rain and slippery delays in the F02 time log.
// The mine checker only enters the rain gauge reading (mm) at the end of the shift.
type F = { work_date: string; shift_code: string; location_code: string; time: string; mm: string; remark: string; edit_reason: string };
const sticky = { date: "", shift: "", loc: "" };

export function WeatherForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const toast = useToast(), ask = useConfirm();
  const { rows: gauges } = useRows<any>("ev_rain_gauge", (r: any) => !r.is_deleted);
  const { rows: shifts } = useRows<any>("ev_unit_shift", (s: any) => !s.is_deleted);
  const { rows: segs } = useRows<any>("ev_activity", (s: any) => !s.is_deleted);
  const { rows: codes } = useRows<any>("pd_activity_code");
  const { rows: locs0 } = useRows<any>("pd_location", (l: any) => l.is_active !== false);
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const { rows: settings } = useRows<any>("pd_setting");
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const [rec, setRec] = useState<any | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [warns, setWarns] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const blank = (date: string): F => ({ work_date: date, shift_code: sticky.shift, location_code: sticky.loc, time: "", mm: "", remark: "", edit_reason: "" });
  const [f, setF] = useState<F>(() => blank(sticky.date || today()));
  const set = <K extends keyof F>(k: K, v: F[K]) => setF(p => ({ ...p, [k]: v }));
  const isEdit = !!rec;

  const st = (k: string) => settings.find((s: any) => s.key === k)?.value;
  const shiftList = az(lists.filter((l: any) => l.list_key === "shift"), (l: any) => l.label || l.code);
  const locs = useMemo(() => az(locs0, (l: any) => l.location_code), [locs0]);
  // the pit of any location: walk up the tree (bench > block > pit)
  const pitOf = (code: string) => { let l = locs0.find((x: any) => x.location_code === code), n = 0; while (l && l.kind !== "pit" && l.parent_code && n++ < 5) l = locs0.find((x: any) => x.location_code === l.parent_code); return l?.kind === "pit" ? l.location_code : ""; };
  const shStart = st(`shift_${f.shift_code}_start`);
  const readAt = f.work_date && f.time ? (shStart ? atShiftTime(toIso(f.work_date, shStart), f.time) : toIso(f.work_date, f.time)) : null;

  // weather of the chosen date, from the F02 time log
  const daySegs = useMemo(() => { const ids = new Map(shifts.filter((s: any) => s.work_date === f.work_date).map((s: any) => [s.id, s.asset_code])); return segs.filter((s: any) => ids.has(s.unit_shift_id)).map((s: any) => ({ ...s, asset_code: ids.get(s.unit_shift_id) })); }, [shifts, segs, f.work_date]);
  const fromLog = useMemo(() => (C ? C.weatherFromLog(daySegs, codes, pitOf) : []), [C, daySegs, codes, locs0]); // eslint-disable-line react-hooks/exhaustive-deps
  const hours = useMemo(() => (C ? C.weatherHours(fromLog) : {}), [C, fromLog]);
  const pitRows = (Object.entries(hours) as [string, any][]).sort(([a], [b]) => (a || "~").localeCompare(b || "~"));
  const mmDay = gauges.filter((g: any) => g.work_date === f.work_date).reduce((a: number, g: any) => a + (g.rainfall_mm ?? 0), 0);

  function build(): any {
    const base = rec ?? { id: crypto.randomUUID(), client_id: crypto.randomUUID(), is_deleted: false, created_at: new Date().toISOString(), status: "draft" };
    return { ...base, work_date: f.work_date, shift_code: f.shift_code, location_code: f.location_code, read_at: readAt, rainfall_mm: f.mm.trim() === "" ? null : Number(f.mm), remark: txt(f.remark), edit_reason: txt(f.edit_reason), device_time: new Date().toISOString() };
  }
  function check(r: any): { e: string[]; w: string[] } {
    const e: string[] = [], w: string[] = [];
    if (!f.shift_code) e.push(L("Pick the shift.", "Pilih shift."));
    if (!f.location_code) e.push(L("Pick where the rain gauge is.", "Pilih lokasi alat ukur hujan."));
    if (!f.time) e.push(L("Enter the time the gauge was read.", "Isi jam pembacaan alat ukur."));
    if (f.mm.trim() === "" || !(Number(f.mm) >= 0)) e.push(L("Rainfall must be 0 mm or more.", "Curah hujan harus 0 mm atau lebih."));
    else if (Number(f.mm) > 500) e.push(L("More than 500 mm in one reading. Check the number.", "Lebih dari 500 mm dalam satu pembacaan. Cek angkanya."));
    if (rec && rec.status !== "draft" && rec.status !== "returned" && !r.edit_reason) e.push(L("A change after submit needs a reason.", "Perubahan setelah kirim perlu alasan."));
    if (e.length) return { e, w };
    if (Number(f.mm) > 0 && !fromLog.some((x: any) => x.kind === "rain")) w.push(L("The gauge shows rain, but no unit logged a rain delay in F02 on this date.", "Alat ukur menunjukkan hujan, tetapi belum ada unit yang mencatat delay hujan di F02 pada tanggal ini."));
    return { e, w };
  }
  async function save() {
    const r = build();
    const { e, w } = check(r);
    setErrors(e); setWarns(w);
    if (e.length) return;
    const { D } = await prod();
    await D.saveRecord("ev_rain_gauge", r);
    Object.assign(sticky, { date: r.work_date, shift: r.shift_code, loc: r.location_code });
    dataChanged();
    if (w.length) toast(L(`Saved, but check this: ${w[0]}`, `Tersimpan, tetapi periksa ini: ${w[0]}`), "warn");
    else toast(L(`Saved on this device: ${r.rainfall_mm} mm`, `Tersimpan di perangkat: ${r.rainfall_mm} mm`));
    reset(r.work_date, w);
    if (w.length) requestAnimationFrame(() => document.getElementById("weather-warn")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  function reset(date = f.work_date, keepWarns: string[] = []) { setRec(null); setF(blank(date)); setErrors([]); setWarns(keepWarns); setSaved(keepWarns.length > 0); }
  async function remove() {
    if (!rec || !await ask(L("Delete this rain gauge reading?", "Hapus pembacaan alat ukur hujan ini?"), { title: L("Delete data?", "Hapus data?"), ok: L("Delete", "Hapus"), danger: true })) return;
    const { D } = await prod();
    await D.saveRecord("ev_rain_gauge", { ...rec, is_deleted: true });
    dataChanged(); toast(L("Deleted", "Dihapus")); reset();
  }
  const load = (r: any) => {
    setRec(r); setErrors([]); setWarns([]); setSaved(false);
    setF({ work_date: r.work_date, shift_code: r.shift_code, location_code: r.location_code, time: hhmm(r.read_at), mm: r.rainfall_mm != null ? String(r.rainfall_mm) : "", remark: r.remark ?? "", edit_reason: "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "shift", label: "Shift", type: "enum", get: r => r.shift_code },
    { k: "loc", label: L("Gauge at", "Alat di"), type: "text", get: r => r.location_code },
    { k: "time", label: L("Read at", "Dibaca"), type: "text", get: r => r.read_at ?? "", show: r => hhmm(r.read_at) },
    { k: "mm", label: "mm", type: "num", get: r => r.rainfall_mm },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  const canEditNow = editable(info, rec), dis = isEdit && !canEditNow;

  return (
    <div className="enter flex flex-col gap-5">
      <form onSubmit={e => { e.preventDefault(); save(); }} autoComplete="off" id="f-weather">
        <Card>
          <CardTitle>{isEdit ? L("Edit", "Ubah") : L("New", "Baru")} · {L("Rain gauge", "Alat ukur hujan")}</CardTitle>
          <fieldset disabled={dis} className="flex min-w-0 flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={e => { set("work_date", e.target.value); sticky.date = e.target.value; }} /></Field>
              <Field label="Shift"><Select name="shift_code" required value={f.shift_code} onChange={e => set("shift_code", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{shiftList.map((s: any) => <option key={s.code} value={s.code}>{s.label || s.code}</option>)}</Select></Field>
              <Field label={L("Gauge location", "Lokasi alat")}>
                <Select name="location_code" required value={f.location_code} onChange={e => set("location_code", e.target.value)}>
                  <option value="">{L("Select", "Pilih")}</option>
                  {locs.map((l: any) => <option key={l.location_code} value={l.location_code}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Read at", "Dibaca jam")}><Input name="time" type="time" required value={f.time} onChange={e => set("time", e.target.value)} /></Field>
              <Field label={L("Rainfall (mm)", "Curah hujan (mm)")}><Input name="mm" type="number" min="0" step="0.1" inputMode="decimal" required value={f.mm} onChange={e => set("mm", e.target.value)} /></Field>
            </div>
            <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={e => set("remark", e.target.value)} /></Field>
            {isEdit && rec.status !== "draft" && rec.status !== "returned" && <Field label={L("Reason for the change *", "Alasan perubahan *")}><Input name="edit_reason" value={f.edit_reason} onChange={e => set("edit_reason", e.target.value)} /></Field>}
          </fieldset>
          {dis && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("This record is already submitted. Ask your supervisor to return it before you change it.", "Catatan ini sudah dikirim. Minta atasan mengembalikannya sebelum diubah.")}</div>}
          {saved && warns.length > 0 && <div id="weather-warn" className="text-sm font-medium text-warning">{L("Saved, but check this:", "Tersimpan, tetapi periksa ini:")}</div>}
          <Msgs errors={errors} warns={warns} />
          {!dis && (
            <div className="flex flex-wrap gap-3">
              <button type="submit" id="b-save" className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{isEdit ? L("Save", "Simpan") : L("Add reading", "Tambah pembacaan")}</button>
              {isEdit && <button type="button" onClick={() => reset()} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{L("Cancel", "Batal")}</button>}
              {isEdit && <button type="button" onClick={remove} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md bg-destructive px-5 text-base font-medium text-destructive-foreground">{L("Delete", "Hapus")}</button>}
            </div>
          )}
        </Card>
      </form>

      <Card>
        <CardTitle>{L("Weather this date", "Cuaca tanggal ini")}</CardTitle>
        <p className="text-sm text-muted-foreground">{L("Rain and slippery hours come from the rain and slippery delays in the time log (F02). When several units wait out the same rain, it counts once.", "Jam hujan dan licin diambil dari delay hujan dan licin di log waktu (F02). Jika beberapa unit menunggu hujan yang sama, dihitung sekali.")} <button type="button" className="font-medium underline" onClick={() => go("time")}>{L("Open the time log", "Buka log waktu")}</button></p>
        {pitRows.length > 0 ? (
          <div className="overflow-x-auto"><table id="weather-day" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">Pit</th><th className="pr-3 text-right">{L("Rain (h)", "Hujan (jam)")}</th><th className="pr-3 text-right">{L("Slippery (h)", "Licin (jam)")}</th><th className="text-right">{L("Units", "Unit")}</th></tr></thead>
            <tbody>{pitRows.map(([pit, h]) => <tr key={pit || "none"} className="border-t"><td className="py-1 pr-3">{pit || L("No location in F02", "Tanpa lokasi di F02")}</td><td className="pr-3 text-right tabular-nums">{fmtH(h.rain_h)}</td><td className="pr-3 text-right tabular-nums">{fmtH(h.slippery_h)}</td><td className="text-right tabular-nums">{h.units}</td></tr>)}</tbody>
          </table></div>
        ) : <div id="weather-day" className="text-sm text-muted-foreground">{L("No rain or slippery delay in the time log on this date.", "Tidak ada delay hujan atau licin di log waktu pada tanggal ini.")}</div>}
        <div id="weather-mm" className="text-sm text-muted-foreground">{L(`Rain gauge total: ${fmtH(mmDay)} mm`, `Total alat ukur hujan: ${fmtH(mmDay)} mm`)}</div>
      </Card>

      <RecordList id="f:ev_rain_gauge" title={L("Rain gauge readings", "Pembacaan alat ukur hujan")} rows={gauges} cols={cols} sort={{ k: "time", dir: -1 }}
        onOpen={r => load(r)} canOpen={() => canPForm(info, "weather")} />
    </div>
  );
}

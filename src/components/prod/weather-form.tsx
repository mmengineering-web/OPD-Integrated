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
import { Pills } from "./settings-view";

// F05 Weather, filled by the mine checker at the end of the shift.
// Period = rain or slippery from a start to an end time, per pit and shift. Gauge = rain gauge reading in mm.
// The periods are the independent record that F02 rain and slippery delays are checked against.
type Mode = "period" | "gauge";
const TBL: Record<Mode, string> = { period: "ev_weather", gauge: "ev_rain_gauge" };
type F = { work_date: string; shift_code: string; location_code: string; kind: string; start: string; end: string; mm: string; remark: string; edit_reason: string };
const sticky = { mode: "period" as Mode, date: "", shift: "", pit: "" };
const KIND = (k: string) => (k === "rain" ? L("Rain", "Hujan") : k === "slippery" ? L("Slippery", "Licin") : k);

export function WeatherForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const toast = useToast(), ask = useConfirm();
  const { rows: events } = useRows<any>("ev_weather", (r: any) => !r.is_deleted);
  const { rows: gauges } = useRows<any>("ev_rain_gauge", (r: any) => !r.is_deleted);
  const { rows: shifts } = useRows<any>("ev_unit_shift", (s: any) => !s.is_deleted);
  const { rows: segs } = useRows<any>("ev_activity", (s: any) => !s.is_deleted);
  const { rows: codes } = useRows<any>("pd_activity_code");
  const { rows: locs0 } = useRows<any>("pd_location", (l: any) => l.is_active !== false);
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const { rows: settings } = useRows<any>("pd_setting");
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const [mode, setModeS] = useState<Mode>(sticky.mode);
  const [rec, setRec] = useState<any | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [warns, setWarns] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const blank = (date: string): F => ({ work_date: date, shift_code: sticky.shift, location_code: sticky.pit, kind: "rain", start: "", end: "", mm: "", remark: "", edit_reason: "" });
  const [f, setF] = useState<F>(() => blank(sticky.date || today()));
  const set = <K extends keyof F>(k: K, v: F[K]) => setF(p => ({ ...p, [k]: v }));
  const isEdit = !!rec;
  const rows = mode === "period" ? events : gauges;

  const st = (k: string) => settings.find((s: any) => s.key === k)?.value;
  const shiftList = az(lists.filter((l: any) => l.list_key === "shift"), (l: any) => l.label || l.code);
  const pits = useMemo(() => az(locs0.filter((l: any) => l.kind === "pit"), (l: any) => l.location_code), [locs0]);
  const locs = useMemo(() => az(locs0, (l: any) => l.location_code), [locs0]);
  // the pit of any location: walk up the tree (bench > block > pit)
  const pitOf = (code: string) => { let l = locs0.find((x: any) => x.location_code === code), n = 0; while (l && l.kind !== "pit" && l.parent_code && n++ < 5) l = locs0.find((x: any) => x.location_code === l.parent_code); return l?.kind === "pit" ? l.location_code : ""; };

  // shift window from the site rules (Settings > Others > Rules)
  const shStart = st(`shift_${f.shift_code}_start`), shHours = Number(st(`shift_${f.shift_code}_hours`) ?? st("default_shift_hours") ?? 12);
  const winStart = f.work_date && shStart ? toIso(f.work_date, shStart) : null;
  const winEnd = winStart ? new Date(new Date(winStart).getTime() + shHours * 36e5).toISOString() : null;
  const startAt = winStart && f.start ? atShiftTime(winStart, f.start) : null;
  const endAt = winStart && f.end ? atShiftTime(winStart, f.end) : null;
  const durH = startAt && endAt ? (new Date(endAt).getTime() - new Date(startAt).getTime()) / 36e5 : null;

  function setMode(m: Mode) { sticky.mode = m; setModeS(m); setRec(null); setF(blank(f.work_date)); setErrors([]); setWarns([]); setSaved(false); }

  function build(): any {
    const base = rec ?? { id: crypto.randomUUID(), client_id: crypto.randomUUID(), is_deleted: false, created_at: new Date().toISOString(), status: "draft" };
    const common = { ...base, work_date: f.work_date, shift_code: f.shift_code, location_code: f.location_code, remark: txt(f.remark), edit_reason: txt(f.edit_reason), device_time: new Date().toISOString() };
    if (mode === "period") return { ...common, kind: f.kind, start_at: startAt, end_at: endAt };
    return { ...common, read_at: winStart && f.start ? atShiftTime(winStart, f.start) : (f.start ? toIso(f.work_date, f.start) : null), rainfall_mm: f.mm.trim() === "" ? null : Number(f.mm) };
  }
  function check(r: any): { e: string[]; w: string[] } {
    const e: string[] = [], w: string[] = [];
    if (!f.shift_code) e.push(L("Pick the shift.", "Pilih shift."));
    if (f.shift_code && !shStart) e.push(L("This shift has no start time. A site admin sets it under Settings > Others > Rules.", "Shift ini belum punya jam mulai. Site admin mengisinya di Pengaturan > Lainnya > Aturan."));
    if (!f.location_code) e.push(mode === "period" ? L("Pick the pit.", "Pilih pit.") : L("Pick where the rain gauge is.", "Pilih lokasi alat ukur hujan."));
    if (mode === "period") {
      if (!f.start || !f.end) e.push(L("Enter the start and end time.", "Isi jam mulai dan selesai."));
      else if (durH != null && durH <= 0) e.push(L("End must be after start.", "Jam selesai harus setelah jam mulai."));
      if (!e.length && events.some((x: any) => x.id !== r.id && x.location_code === r.location_code && x.kind === r.kind && new Date(x.start_at) < new Date(r.end_at) && new Date(x.end_at) > new Date(r.start_at)))
        e.push(L(`This ${KIND(r.kind).toLowerCase()} period overlaps another one at ${r.location_code}. Change the times or open the other row.`, `Periode ${KIND(r.kind).toLowerCase()} ini tumpang tindih dengan yang lain di ${r.location_code}. Ubah jamnya atau buka baris yang lain.`));
    } else {
      if (!f.start) e.push(L("Enter the time the gauge was read.", "Isi jam pembacaan alat ukur."));
      if (f.mm.trim() === "" || !(Number(f.mm) >= 0)) e.push(L("Rainfall must be 0 mm or more.", "Curah hujan harus 0 mm atau lebih."));
      else if (Number(f.mm) > 500) e.push(L("More than 500 mm in one reading. Check the number.", "Lebih dari 500 mm dalam satu pembacaan. Cek angkanya."));
    }
    if (rec && rec.status !== "draft" && rec.status !== "returned" && !r.edit_reason) e.push(L("A change after submit needs a reason.", "Perubahan setelah kirim perlu alasan."));
    if (e.length) return { e, w };
    if (mode === "period" && winStart && winEnd && (new Date(r.start_at) < new Date(winStart) || new Date(r.end_at) > new Date(winEnd))) w.push(L(`The period runs outside the ${f.shift_code} shift (${hhmm(winStart)} to ${hhmm(winEnd)}).`, `Periode di luar shift ${f.shift_code} (${hhmm(winStart)} sampai ${hhmm(winEnd)}).`));
    if (mode === "gauge" && Number(f.mm) > 0 && !events.some((x: any) => x.work_date === r.work_date && x.kind === "rain")) w.push(L("The gauge shows rain, but no rain period is recorded for this date.", "Alat ukur menunjukkan hujan, tetapi belum ada periode hujan di tanggal ini."));
    return { e, w };
  }
  async function save() {
    const r = build();
    const { e, w } = check(r);
    setErrors(e); setWarns(w);
    if (e.length) return;
    const { D } = await prod();
    await D.saveRecord(TBL[mode], r);
    Object.assign(sticky, { date: r.work_date, shift: r.shift_code, pit: mode === "period" ? r.location_code : sticky.pit });
    dataChanged();
    const what = mode === "period" ? `${KIND(r.kind)} ${r.location_code} ${fmtH(durH)} h` : `${r.rainfall_mm} mm`;
    if (w.length) toast(L(`Saved, but check this: ${w[0]}`, `Tersimpan, tetapi periksa ini: ${w[0]}`), "warn");
    else toast(L(`Saved on this device: ${what}`, `Tersimpan di perangkat: ${what}`));
    reset(r.work_date, w);
    if (w.length) requestAnimationFrame(() => document.getElementById("weather-warn")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  function reset(date = f.work_date, keepWarns: string[] = []) { setRec(null); setF(p => ({ ...blank(date), kind: p.kind })); setErrors([]); setWarns(keepWarns); setSaved(keepWarns.length > 0); }
  async function remove() {
    if (!rec || !await ask(L("Delete this weather row?", "Hapus baris cuaca ini?"), { title: L("Delete data?", "Hapus data?"), ok: L("Delete", "Hapus"), danger: true })) return;
    const { D } = await prod();
    await D.saveRecord(TBL[mode], { ...rec, is_deleted: true });
    dataChanged(); toast(L("Deleted", "Dihapus")); reset();
  }
  const load = (r: any) => {
    setRec(r); setErrors([]); setWarns([]); setSaved(false);
    setF({ work_date: r.work_date, shift_code: r.shift_code, location_code: r.location_code, kind: r.kind ?? "rain", start: hhmm(mode === "period" ? r.start_at : r.read_at), end: hhmm(r.end_at), mm: r.rainfall_mm != null ? String(r.rainfall_mm) : "", remark: r.remark ?? "", edit_reason: "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // the date at a glance: hours per pit, gauge total, and F02 weather delays that no period covers
  const dayEvents = useMemo(() => events.filter((x: any) => x.work_date === f.work_date), [events, f.work_date]);
  const hours = useMemo(() => (C ? C.weatherHours(dayEvents) : {}), [C, dayEvents]);
  const mmDay = gauges.filter((g: any) => g.work_date === f.work_date).reduce((a: number, g: any) => a + (g.rainfall_mm ?? 0), 0);
  const daySegs = useMemo(() => { const ids = new Map(shifts.filter((s: any) => s.work_date === f.work_date).map((s: any) => [s.id, s.asset_code])); return segs.filter((s: any) => ids.has(s.unit_shift_id)).map((s: any) => ({ ...s, asset_code: ids.get(s.unit_shift_id) })); }, [shifts, segs, f.work_date]);
  const gaps = useMemo(() => (C ? C.weatherVsLog(dayEvents, daySegs, codes, pitOf) : []), [C, dayEvents, daySegs, codes, locs0]); // eslint-disable-line react-hooks/exhaustive-deps

  const cols: Col[] = mode === "period" ? [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "shift", label: "Shift", type: "enum", get: r => r.shift_code },
    { k: "pit", label: "Pit", type: "text", get: r => r.location_code },
    { k: "kind", label: L("Kind", "Jenis"), type: "enum", get: r => r.kind, lab: KIND },
    { k: "from", label: L("From", "Dari"), type: "text", get: r => r.start_at ?? "", show: r => hhmm(r.start_at) },
    { k: "to", label: L("To", "Sampai"), type: "text", get: r => r.end_at ?? "", show: r => hhmm(r.end_at) },
    { k: "h", label: L("Hours", "Jam"), type: "num", get: r => (new Date(r.end_at).getTime() - new Date(r.start_at).getTime()) / 36e5, show: r => fmtH((new Date(r.end_at).getTime() - new Date(r.start_at).getTime()) / 36e5) },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ] : [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "shift", label: "Shift", type: "enum", get: r => r.shift_code },
    { k: "loc", label: L("Gauge at", "Alat di"), type: "text", get: r => r.location_code },
    { k: "time", label: L("Read at", "Dibaca"), type: "text", get: r => r.read_at ?? "", show: r => hhmm(r.read_at) },
    { k: "mm", label: "mm", type: "num", get: r => r.rainfall_mm },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];

  const canEditNow = editable(info, rec), dis = isEdit && !canEditNow;
  const title = { period: L("Rain and slippery", "Hujan dan licin"), gauge: L("Rain gauge", "Alat ukur hujan") };
  const btn = { period: L("Add period", "Tambah periode"), gauge: L("Add reading", "Tambah pembacaan") };
  const pitRows = Object.entries(hours) as [string, any][];

  return (
    <div className="enter flex flex-col gap-5">
      <Pills label={L("Weather row type", "Jenis baris cuaca")} cur={mode} on={k => setMode(k as Mode)} items={[["period", title.period], ["gauge", title.gauge]]} />
      <form onSubmit={e => { e.preventDefault(); save(); }} autoComplete="off" id="f-weather">
        <Card>
          <CardTitle>{isEdit ? L("Edit", "Ubah") : L("New", "Baru")} · {title[mode]}</CardTitle>
          <fieldset disabled={dis} className="flex min-w-0 flex-col gap-4">
            {mode === "period" && !pits.length && <div className="text-sm text-muted-foreground">{L("No pit is set up yet. A site admin adds locations of kind pit under Settings > Locations.", "Belum ada pit. Site admin menambahkan lokasi berjenis pit di Pengaturan > Lokasi.")} <button type="button" className="font-medium underline" onClick={() => go("settings")}>{L("Open Settings", "Buka Pengaturan")}</button></div>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={e => { set("work_date", e.target.value); sticky.date = e.target.value; }} /></Field>
              <Field label="Shift"><Select name="shift_code" required value={f.shift_code} onChange={e => set("shift_code", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{shiftList.map((s: any) => <option key={s.code} value={s.code}>{s.label || s.code}</option>)}</Select></Field>
              <Field label={mode === "period" ? "Pit" : L("Gauge location", "Lokasi alat")}>
                <Select name="location_code" required value={f.location_code} onChange={e => set("location_code", e.target.value)}>
                  <option value="">{L("Select", "Pilih")}</option>
                  {(mode === "period" ? pits : locs).map((l: any) => <option key={l.location_code} value={l.location_code}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}
                </Select>
              </Field>
              {mode === "period" && <Field label={L("Kind", "Jenis")}><Select name="kind" required value={f.kind} onChange={e => set("kind", e.target.value)}><option value="rain">{KIND("rain")}</option><option value="slippery">{KIND("slippery")}</option></Select></Field>}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={mode === "period" ? L("From", "Dari") : L("Read at", "Dibaca jam")}><Input name="start" type="time" required value={f.start} onChange={e => set("start", e.target.value)} /></Field>
              {mode === "period" && <Field label={L("To", "Sampai")} hint={durH != null && durH > 0 ? L(`${fmtH(durH)} h`, `${fmtH(durH)} jam`) : undefined}><Input name="end" type="time" required value={f.end} onChange={e => set("end", e.target.value)} /></Field>}
              {mode === "gauge" && <Field label={L("Rainfall (mm)", "Curah hujan (mm)")}><Input name="mm" type="number" min="0" step="0.1" inputMode="decimal" required value={f.mm} onChange={e => set("mm", e.target.value)} /></Field>}
            </div>
            {winStart && winEnd && <div className="text-sm text-muted-foreground">{L(`${f.shift_code} shift: ${hhmm(winStart)} to ${hhmm(winEnd)}. A time before the shift start counts as the next day.`, `Shift ${f.shift_code}: ${hhmm(winStart)} sampai ${hhmm(winEnd)}. Jam sebelum mulai shift dihitung hari berikutnya.`)}</div>}
            <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={e => set("remark", e.target.value)} /></Field>
            {isEdit && rec.status !== "draft" && rec.status !== "returned" && <Field label={L("Reason for the change *", "Alasan perubahan *")}><Input name="edit_reason" value={f.edit_reason} onChange={e => set("edit_reason", e.target.value)} /></Field>}
          </fieldset>
          {dis && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("This record is already submitted. Ask your supervisor to return it before you change it.", "Catatan ini sudah dikirim. Minta atasan mengembalikannya sebelum diubah.")}</div>}
          {saved && warns.length > 0 && <div id="weather-warn" className="text-sm font-medium text-warning">{L("Saved, but check this:", "Tersimpan, tetapi periksa ini:")}</div>}
          <Msgs errors={errors} warns={warns} />
          {!dis && (
            <div className="flex flex-wrap gap-3">
              <button type="submit" id="b-save" className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{isEdit ? L("Save", "Simpan") : btn[mode]}</button>
              {isEdit && <button type="button" onClick={() => reset()} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{L("Cancel", "Batal")}</button>}
              {isEdit && <button type="button" onClick={remove} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md bg-destructive px-5 text-base font-medium text-destructive-foreground">{L("Delete", "Hapus")}</button>}
            </div>
          )}
        </Card>
      </form>

      {(pitRows.length > 0 || mmDay > 0) && (
        <Card>
          <CardTitle>{L("Weather this date", "Cuaca tanggal ini")}</CardTitle>
          <div className="overflow-x-auto"><table id="weather-day" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">Pit</th><th className="pr-3 text-right">{L("Rain (h)", "Hujan (jam)")}</th><th className="text-right">{L("Slippery (h)", "Licin (jam)")}</th></tr></thead>
            <tbody>{pitRows.map(([pit, h]) => <tr key={pit} className="border-t"><td className="py-1 pr-3">{pit}</td><td className="pr-3 text-right tabular-nums">{fmtH(h.rain_h)}</td><td className="text-right tabular-nums">{fmtH(h.slippery_h)}</td></tr>)}</tbody>
          </table></div>
          <div id="weather-mm" className="text-sm text-muted-foreground">{L(`Rain gauge total: ${fmtH(mmDay)} mm`, `Total alat ukur hujan: ${fmtH(mmDay)} mm`)}</div>
        </Card>
      )}

      {gaps.length > 0 && (
        <Card>
          <CardTitle>{L("F02 delays with no weather period", "Delay F02 tanpa periode cuaca")}</CardTitle>
          <p className="text-sm text-muted-foreground">{L("These units logged rain or slippery in the time log (F02), but no matching period is recorded here for their pit. Add the period, or ask the foreman to correct the time log.", "Unit ini mencatat hujan atau licin di log waktu (F02), tetapi belum ada periode yang cocok untuk pitnya di sini. Tambah periodenya, atau minta foreman memperbaiki log waktu.")}</p>
          <div className="overflow-x-auto"><table id="weather-gaps" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">Unit</th><th className="pr-3">Pit</th><th className="pr-3">{L("Kind", "Jenis")}</th><th className="pr-3 text-right">{L("Logged (h)", "Dicatat (jam)")}</th><th className="text-right">{L("Not covered (h)", "Tidak tercakup (jam)")}</th></tr></thead>
            <tbody>{gaps.map((g: any) => <tr key={g.segment_id} className="border-t"><td className="py-1 pr-3">{g.asset_code}</td><td className="pr-3">{g.pit_code || "–"}</td><td className="pr-3">{KIND(g.kind)}</td><td className="pr-3 text-right tabular-nums">{fmtH(g.logged_h)}</td><td className="text-right font-medium tabular-nums text-warning">{fmtH(g.uncovered_h)}</td></tr>)}</tbody>
          </table></div>
        </Card>
      )}

      <RecordList key={mode} id={`f:${TBL[mode]}`} title={title[mode]} rows={rows} cols={cols} sort={{ k: mode === "period" ? "from" : "time", dir: -1 }}
        onOpen={r => load(r)} canOpen={() => canPForm(info, "weather")} />
    </div>
  );
}

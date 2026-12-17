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

// F04 Fuel: three kinds of row. Issue = fuel into a unit (needs its F01 shift). Receipt = delivery into a tank. Dip = measured tank stock.
// Book stock = last dip + receipts - issues; each dip is checked against it (K10). Litres per engine hour (K9) is shown, not judged yet.
type Mode = "issue" | "receipt" | "dip";
const TBL: Record<Mode, string> = { issue: "ev_fuel_issue", receipt: "ev_fuel_receipt", dip: "ev_fuel_dip" };
const AT: Record<Mode, string> = { issue: "issued_at", receipt: "received_at", dip: "dip_at" };
type F = { work_date: string; unit_shift_id: string; tank_code: string; time: string; litres: string; hm: string; note: string; edit_reason: string };
const sticky = { mode: "issue" as Mode, date: "", tank: "" };   // survives tab switches
const nowHm = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const L_ = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v).toLocaleString("en-US")} L`);

export function FuelForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const toast = useToast(), ask = useConfirm();
  const { rows: shifts } = useRows<any>("ev_unit_shift", (s: any) => !s.is_deleted);
  const { rows: segs } = useRows<any>("ev_activity", (s: any) => !s.is_deleted);
  const { rows: issues } = useRows<any>("ev_fuel_issue", (r: any) => !r.is_deleted);
  const { rows: receipts } = useRows<any>("ev_fuel_receipt", (r: any) => !r.is_deleted);
  const { rows: dips } = useRows<any>("ev_fuel_dip", (r: any) => !r.is_deleted);
  const { rows: trips } = useRows<any>("ev_trip", (r: any) => !r.is_deleted);
  const { rows: tanks0 } = useRows<any>("pd_fuel_tank", (t: any) => t.is_active !== false);
  const { rows: codes } = useRows<any>("pd_activity_code");
  const { rows: foremen } = useRows<any>("pd_foreman");
  const { rows: settings } = useRows<any>("pd_setting");
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const [mode, setModeS] = useState<Mode>(sticky.mode);
  const [rec, setRec] = useState<any | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [warns, setWarns] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const blank = (date: string): F => ({ work_date: date, unit_shift_id: "", tank_code: sticky.tank, time: date === today() ? nowHm() : "", litres: "", hm: "", note: "", edit_reason: "" });
  const [f, setF] = useState<F>(() => blank(sticky.date || today()));
  const set = <K extends keyof F>(k: K, v: F[K]) => setF(p => ({ ...p, [k]: v }));
  const isEdit = !!rec;
  const rows = mode === "issue" ? issues : mode === "receipt" ? receipts : dips;

  const tanks = useMemo(() => az(tanks0, (t: any) => t.tank_code), [tanks0]);
  const tank = tanks0.find((t: any) => t.tank_code === f.tank_code) ?? null;
  const fname = (id: string) => foremen.find((x: any) => x.id === id)?.full_name ?? "";
  const dayShifts = useMemo(() => az(shifts.filter((s: any) => s.work_date === f.work_date), (s: any) => `${s.asset_code} ${s.shift_code}`), [shifts, f.work_date]);
  const shift = shifts.find((s: any) => s.id === f.unit_shift_id) ?? null;
  const tolPct = Number(settings.find((s: any) => s.key === "fuel_tank_tolerance_pct")?.value ?? 2);
  const litres = Number(f.litres);
  const hasL = f.litres.trim() !== "" && Number.isFinite(litres);

  // the moment of this row, as stored
  const at = mode === "issue" ? (shift && f.time ? atShiftTime(shift.shift_start, f.time) : null) : (f.work_date && f.time ? toIso(f.work_date, f.time) : null);
  // book stock of the chosen tank just before this row (the row being edited is left out)
  const skip = rec?.id;
  const book = C && f.tank_code && at ? C.tankBookAt(f.tank_code, at, dips, mode === "receipt" ? receipts.filter((r: any) => r.id !== skip) : receipts, mode === "issue" ? issues.filter((r: any) => r.id !== skip) : issues, mode === "dip" ? skip : undefined) : null;
  const after = book && hasL ? (mode === "issue" ? book.book_l - litres : mode === "receipt" ? book.book_l + litres : litres) : null;
  const dipCheck = C && mode === "dip" && hasL ? C.checkDip(litres, book, tolPct) : null;
  // issue: the unit's fuel and engine hours in this shift (K9)
  const unitIssued = shift ? issues.filter((r: any) => r.asset_code === shift.asset_code && r.work_date === shift.work_date && r.shift_code === shift.shift_code && r.id !== skip).reduce((a: number, r: any) => a + r.litres, 0) + (hasL ? litres : 0) : 0;
  const engineH = C && shift ? C.unitShiftHours(shift, segs.filter((s: any) => s.unit_shift_id === shift.id), codes).engine_h : null;
  const lph = C && engineH ? C.litresPerEngineHour(unitIssued, engineH) : null;

  function setMode(m: Mode) { sticky.mode = m; setModeS(m); setRec(null); setF(blank(f.work_date)); setErrors([]); setWarns([]); setSaved(false); }

  function build(): any {
    const base = rec ?? { id: crypto.randomUUID(), client_id: crypto.randomUUID(), is_deleted: false, created_at: new Date().toISOString(), status: "draft" };
    const common = { ...base, tank_code: f.tank_code, litres: hasL ? litres : null, [AT[mode]]: at, edit_reason: txt(f.edit_reason), device_time: new Date().toISOString() };
    if (mode === "issue") return { ...common, work_date: shift?.work_date ?? f.work_date, shift_code: shift?.shift_code ?? "", contractor_code: shift?.contractor_code ?? "", foreman_id: shift?.foreman_id ?? "", asset_code: shift?.asset_code ?? "", hm_at_issue: f.hm.trim() === "" ? null : Number(f.hm), remark: txt(f.note) };
    if (mode === "receipt") return { ...common, work_date: f.work_date, delivery_note: txt(f.note) };
    return { ...common, work_date: f.work_date };
  }
  function check(r: any): { e: string[]; w: string[] } {
    const e: string[] = [], w: string[] = [];
    if (mode === "issue" && !shift) e.push(L("Pick the unit. It must have a unit shift for this date (F01).", "Pilih unit. Unit harus punya shift unit di tanggal ini (F01)."));
    if (!f.tank_code) e.push(L("Pick the tank.", "Pilih tangki."));
    if (!f.time) e.push(L("Enter the time.", "Isi jam."));
    if (!hasL || (mode === "dip" ? litres < 0 : litres <= 0)) e.push(mode === "dip" ? L("Litres must be 0 or more.", "Liter harus 0 atau lebih.") : L("Litres must be more than 0.", "Liter harus lebih dari 0."));
    else if (tank?.capacity_l && litres > Number(tank.capacity_l)) e.push(L(`More than the tank holds (${L_(Number(tank.capacity_l))}). Check the number.`, `Lebih dari kapasitas tangki (${L_(Number(tank.capacity_l))}). Cek angkanya.`));
    if (mode === "issue" && f.hm.trim() !== "" && !(Number(f.hm) >= 0)) e.push(L("Hour meter must be 0 or more.", "Hour meter harus 0 atau lebih."));
    if (rec && rec.status !== "draft" && rec.status !== "returned" && !r.edit_reason) e.push(L("A change after submit needs a reason.", "Perubahan setelah kirim perlu alasan."));
    if (e.length) return { e, w };
    if (mode === "issue" && shift && r.issued_at && (new Date(r.issued_at) < new Date(shift.shift_start) || new Date(r.issued_at) > new Date(shift.shift_end))) w.push(L("The issue time is outside the unit's shift.", "Jam pengisian di luar shift unit."));
    if (mode === "issue" && shift && r.hm_at_issue != null && ((shift.hm_start != null && r.hm_at_issue < shift.hm_start) || (shift.hm_end != null && r.hm_at_issue > shift.hm_end))) w.push(L(`Hour meter ${r.hm_at_issue} is outside the shift's ${shift.hm_start ?? "?"} to ${shift.hm_end ?? "?"} (F01).`, `Hour meter ${r.hm_at_issue} di luar ${shift.hm_start ?? "?"} sampai ${shift.hm_end ?? "?"} shift ini (F01).`));
    if (mode === "issue" && after != null && after < 0) w.push(L(`The tank book goes below zero (${L_(after)}). A receipt or dip may be missing.`, `Stok buku tangki jadi minus (${L_(after)}). Mungkin ada penerimaan atau dip yang belum dicatat.`));
    if (mode === "receipt" && after != null && tank?.capacity_l && after > Number(tank.capacity_l)) w.push(L(`The tank book goes above its capacity (${L_(after)} of ${L_(Number(tank.capacity_l))}). A dip or issue may be missing.`, `Stok buku tangki melebihi kapasitas (${L_(after)} dari ${L_(Number(tank.capacity_l))}). Mungkin ada dip atau pengeluaran yang belum dicatat.`));
    if (mode === "dip" && dipCheck?.flag === "WARN") w.push(L(`Dip differs from the book by ${L_(dipCheck.diff_l)} (${dipCheck.diff_pct ?? "–"}%), more than ${tolPct}%. Check for a missing receipt or issue, or a leak.`, `Dip beda ${L_(dipCheck.diff_l)} (${dipCheck.diff_pct ?? "–"}%) dari stok buku, lebih dari ${tolPct}%. Cek penerimaan atau pengeluaran yang belum dicatat, atau kebocoran.`));
    return { e, w };
  }
  async function save() {
    const r = build();
    const { e, w } = check(r);
    setErrors(e); setWarns(w);
    if (e.length) return;
    const { D } = await prod();
    await D.saveRecord(TBL[mode], r);
    Object.assign(sticky, { date: r.work_date, tank: r.tank_code });
    dataChanged();
    const what = mode === "issue" ? `${r.asset_code} ${L_(r.litres)}` : L_(r.litres);
    if (w.length) toast(L(`Saved, but check this: ${w[0]}`, `Tersimpan, tetapi periksa ini: ${w[0]}`), "warn");
    else toast(L(`Saved on this device: ${what}`, `Tersimpan di perangkat: ${what}`));
    reset(r.work_date, w);
    if (w.length) requestAnimationFrame(() => document.getElementById("fuel-warn")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  function reset(date = f.work_date, keepWarns: string[] = []) { setRec(null); setF(blank(date)); setErrors([]); setWarns(keepWarns); setSaved(keepWarns.length > 0); }
  async function remove() {
    if (!rec || !await ask(L("Delete this fuel row?", "Hapus baris BBM ini?"), { title: L("Delete data?", "Hapus data?"), ok: L("Delete", "Hapus"), danger: true })) return;
    const { D } = await prod();
    await D.saveRecord(TBL[mode], { ...rec, is_deleted: true });
    dataChanged(); toast(L("Deleted", "Dihapus")); reset();
  }
  const load = (r: any) => {
    const sh = mode === "issue" ? shifts.find((s: any) => s.asset_code === r.asset_code && s.work_date === r.work_date && s.shift_code === r.shift_code) : null;
    setRec(r); setErrors([]); setWarns([]); setSaved(false);
    setF({ work_date: r.work_date, unit_shift_id: sh?.id ?? "", tank_code: r.tank_code, time: hhmm(r[AT[mode]]), litres: String(r.litres), hm: r.hm_at_issue != null ? String(r.hm_at_issue) : "", note: (mode === "issue" ? r.remark : r.delivery_note) ?? "", edit_reason: "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // stock of every tank after the last recorded row (rows can carry a later time today)
  const stock = useMemo(() => (C ? tanks.map((t: any) => ({ t, b: C.tankBookAt(t.tank_code, "9999-12-31T00:00:00Z", dips, receipts, issues) })) : []), [C, tanks, dips, receipts, issues]);

  // fuel ratio of the chosen date: litres per BCM (overburden) or per tonne (ore), per contractor
  const frDay = useMemo(() => (C ? C.fuelRatio(issues.filter((r: any) => r.work_date === f.work_date), trips.filter((t: any) => t.work_date === f.work_date), shifts) : []), [C, issues, trips, shifts, f.work_date]);

  const sname = (r: any) => r.asset_code ?? "";
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "time", label: L("Time", "Jam"), type: "text", get: r => r[AT[mode]] ?? "", show: r => hhmm(r[AT[mode]]) || "–" },
    ...(mode === "issue" ? [{ k: "unit", label: "Unit", type: "text", get: sname } as Col] : []),
    { k: "tank", label: L("Tank", "Tangki"), type: "text", get: r => r.tank_code },
    { k: "litres", label: L("Litres", "Liter"), type: "num", get: r => r.litres, show: r => L_(r.litres) },
    ...(mode === "issue" ? [{ k: "hm", label: "HM", type: "num", get: (r: any) => r.hm_at_issue, show: (r: any) => (r.hm_at_issue != null ? String(r.hm_at_issue) : "–") } as Col] : []),
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];

  const canEditNow = editable(info, rec), dis = isEdit && !canEditNow;
  const noTank = !tanks.length;
  const title = { issue: L("Issue to unit", "Pengisian ke unit"), receipt: L("Receipt into tank", "Penerimaan ke tangki"), dip: L("Tank dip", "Dip tangki") };
  const btn = { issue: L("Add issue", "Tambah pengisian"), receipt: L("Add receipt", "Tambah penerimaan"), dip: L("Add dip", "Tambah dip") };

  return (
    <div className="enter flex flex-col gap-5">
      <Pills label={L("Fuel row type", "Jenis baris BBM")} cur={mode} on={k => setMode(k as Mode)} items={[["issue", title.issue], ["receipt", title.receipt], ["dip", title.dip]]} />
      <form onSubmit={e => { e.preventDefault(); save(); }} autoComplete="off" id="f-fuel">
        <Card>
          <CardTitle>{isEdit ? L("Edit", "Ubah") : L("New", "Baru")} · {title[mode]}</CardTitle>
          <fieldset disabled={dis} className="flex min-w-0 flex-col gap-4">
            {noTank && <div className="text-sm text-muted-foreground">{L("No fuel tank is set up yet. A site admin adds it under Settings > Others > Fuel tanks.", "Belum ada tangki BBM. Site admin menambahkannya di Pengaturan > Lainnya > Tangki BBM.")} <button type="button" className="font-medium underline" onClick={() => go("settings")}>{L("Open Settings", "Buka Pengaturan")}</button></div>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={e => { setF(p => ({ ...p, work_date: e.target.value, unit_shift_id: "" })); sticky.date = e.target.value; }} /></Field>
              {mode === "issue" && (
                <Field label="Unit" className="col-span-2">
                  <Select name="unit_shift_id" required value={f.unit_shift_id} onChange={e => set("unit_shift_id", e.target.value)}>
                    <option value="">{L("Select", "Pilih")}</option>
                    {dayShifts.map((s: any) => <option key={s.id} value={s.id}>{s.asset_code} · {s.shift_code} · {fname(s.foreman_id)}</option>)}
                  </Select>
                </Field>
              )}
              <Field label={L("Tank", "Tangki")}>
                <Select name="tank_code" required value={f.tank_code} onChange={e => set("tank_code", e.target.value)}>
                  <option value="">{L("Select", "Pilih")}</option>
                  {tanks.map((t: any) => <option key={t.tank_code} value={t.tank_code}>{t.tank_code}{t.location_code ? ` · ${t.location_code}` : ""}</option>)}
                </Select>
              </Field>
            </div>
            {mode === "issue" && !dayShifts.length && <div className="text-sm text-muted-foreground">{L("No unit has a unit shift on this date.", "Belum ada unit dengan shift unit di tanggal ini.")} <button type="button" className="font-medium underline" onClick={() => go("unit")}>{L("Create one in Unit shift", "Buat di Shift unit")}</button></div>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Time", "Jam")}><Input name="time" type="time" required value={f.time} onChange={e => set("time", e.target.value)} /></Field>
              <Field label={mode === "dip" ? L("Measured litres", "Liter terukur") : L("Litres", "Liter")}><Input name="litres" type="number" min="0" step="1" inputMode="numeric" required value={f.litres} onChange={e => set("litres", e.target.value)} /></Field>
              {mode === "issue" && <Field label={L("Hour meter (optional)", "Hour meter (opsional)")}><Input name="hm" type="number" min="0" step="0.1" inputMode="decimal" value={f.hm} onChange={e => set("hm", e.target.value)} /></Field>}
            </div>
            <div id="fuel-live" className="grid grid-cols-3 gap-2" aria-live="polite">
              {mode === "issue" ? <>
                <Tile label={L("Unit this shift", "Unit shift ini")} value={shift ? L_(unitIssued) : "–"} />
                <Tile label={L("Engine hours (F02)", "Jam mesin (F02)")} value={engineH != null ? fmtH(engineH) : "–"} />
                <Tile label={L("Litres per engine hour", "Liter per jam mesin")} value={lph != null ? String(lph) : "–"} />
              </> : <>
                <Tile label={L("Book stock before", "Stok buku sebelum")} value={book ? L_(book.book_l) : L("No dip yet", "Belum ada dip")} />
                <Tile label={mode === "dip" ? L("Difference", "Selisih") : L("Book stock after", "Stok buku sesudah")} value={mode === "dip" ? (dipCheck?.diff_l != null ? `${dipCheck.diff_l > 0 ? "+" : ""}${L_(dipCheck.diff_l)}` : "–") : L_(after)} />
                <Tile label={L("Capacity", "Kapasitas")} value={tank?.capacity_l ? L_(Number(tank.capacity_l)) : "–"} />
              </>}
            </div>
            {mode !== "dip" && <Field label={mode === "receipt" ? L("Delivery note (optional)", "Surat jalan (opsional)") : L("Remarks", "Catatan")}><Textarea name="note" rows={2} value={f.note} onChange={e => set("note", e.target.value)} /></Field>}
            {isEdit && rec.status !== "draft" && rec.status !== "returned" && <Field label={L("Reason for the change *", "Alasan perubahan *")}><Input name="edit_reason" value={f.edit_reason} onChange={e => set("edit_reason", e.target.value)} /></Field>}
          </fieldset>
          {dis && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("This record is already submitted. Ask your supervisor to return it before you change it.", "Catatan ini sudah dikirim. Minta atasan mengembalikannya sebelum diubah.")}</div>}
          {saved && warns.length > 0 && <div id="fuel-warn" className="text-sm font-medium text-warning">{L("Saved, but check this:", "Tersimpan, tetapi periksa ini:")}</div>}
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

      {stock.length > 0 && (
        <Card>
          <CardTitle>{L("Tank stock (book)", "Stok tangki (buku)")}</CardTitle>
          <div className="overflow-x-auto"><table id="tank-stock" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">{L("Tank", "Tangki")}</th><th className="pr-3 text-right">{L("Last dip", "Dip terakhir")}</th><th className="pr-3 text-right">{L("Received", "Diterima")}</th><th className="pr-3 text-right">{L("Issued", "Dikeluarkan")}</th><th className="text-right">{L("Book", "Buku")}</th></tr></thead>
            <tbody>{stock.map(({ t, b }: any) => <tr key={t.tank_code} className="border-t"><td className="py-1 pr-3">{t.tank_code}</td>{b ? <><td className="pr-3 text-right tabular-nums">{L_(b.dip_l)}</td><td className="pr-3 text-right tabular-nums">{L_(b.received_l)}</td><td className="pr-3 text-right tabular-nums">{L_(b.issued_l)}</td><td className="text-right font-medium tabular-nums">{L_(b.book_l)}</td></> : <td colSpan={4} className="text-right text-muted-foreground">{L("No dip yet: add a dip to start the book", "Belum ada dip: tambah dip untuk memulai buku")}</td>}</tr>)}</tbody>
          </table></div>
        </Card>
      )}

      {frDay.length > 0 && (
        <Card>
          <CardTitle>{L("Fuel ratio this date", "Fuel ratio tanggal ini")}</CardTitle>
          <p className="text-sm text-muted-foreground">{L("Fuel issued per material moved (F03). Each unit's fuel goes to what it hauled or loaded; units without trips are spread by the day's trips.", "BBM per material yang dipindahkan (F03). BBM tiap unit dibagi ke material yang diangkut atau dimuatnya; unit tanpa rit dibagi menurut rit hari itu.")}</p>
          <div className="overflow-x-auto"><table id="fuel-ratio" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">{L("Contractor", "Kontraktor")}</th><th className="pr-3">Material</th><th className="pr-3 text-right">{L("Fuel", "BBM")}</th><th className="pr-3 text-right">{L("Moved", "Dipindahkan")}</th><th className="text-right">FR</th></tr></thead>
            <tbody>{frDay.map((r: any, i: number) => <tr key={i} className="border-t"><td className="py-1 pr-3">{r.contractor_code}</td><td className="pr-3">{r.material_code || L("No trips", "Tanpa rit")}</td><td className="pr-3 text-right tabular-nums">{L_(r.litres)}</td><td className="pr-3 text-right tabular-nums">{r.material_code ? `${fmtH(r.qty)} ${r.material_code === "overburden" ? "BCM" : "t"}` : "–"}</td><td className="text-right font-medium tabular-nums">{r.fr != null ? `${r.fr} ${r.unit}` : "–"}</td></tr>)}</tbody>
          </table></div>
        </Card>
      )}

      <RecordList key={mode} id={`f:${TBL[mode]}`} title={title[mode]} rows={rows} cols={cols} sort={{ k: "time", dir: -1 }}
        onOpen={r => load(r)} canOpen={() => canPForm(info, "fuel")} />
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return <div className="rounded-lg border bg-card px-3 py-2"><div className="text-xs text-muted-foreground">{label}</div><div className="text-lg font-semibold tabular-nums">{value}</div></div>;
}

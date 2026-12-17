"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select, Textarea } from "../ui/input";
import { Field, today, txt } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { az, useRows, canPForm, type PInfo } from "@/lib/prod-boot";
import { HSE_COUNTS, REPAIR_STATUS, RISK_LEVELS } from "@/lib/prod/defs.js";
import { statusLabel } from "./unit-form";
import { Pills } from "./settings-view";
import { EntryCard, intOk, listOpts, useEntry } from "./entry-kit";

// F08 HSE and hazard. Counts: one row per date and shift for the whole site. A lost time injury, fire, environmental case
// or fatality above 0 must reach the HSE officer and KTT at once; the app has no push yet, so it says so on screen.
// Hazard: one row per hazard. Location, category, description, action, owner and due date are required (CDSM rule P8).
type Mode = "counts" | "hazard";
const sticky = { mode: "counts" as Mode, date: "", shift: "", loc: "" };
const lab = (arr: any[], c: string) => { const x = arr.find((i: any) => i.code === c); return x ? L(x.en, x.id) : c; };

export function HseForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const [mode, setModeS] = useState<Mode>(sticky.mode);
  const setMode = (m: Mode) => { sticky.mode = m; setModeS(m); };
  const { rows: hazards } = useRows<any>("ev_hazard");
  const open = hazards.filter((h: any) => h.repair_status !== "closed");
  const overdue = open.filter((h: any) => h.due_date < today());
  return (
    <div className="enter flex flex-col gap-5">
      <Pills label={L("HSE row type", "Jenis baris HSE")} cur={mode} on={k => setMode(k as Mode)} items={[["counts", L("Daily counts", "Hitungan harian")], ["hazard", L("Hazard report", "Laporan hazard")]]} />
      {mode === "counts" ? <CountsEntry info={info} /> : <HazardEntry info={info} go={go} hazards={hazards} />}
      <Card>
        <CardTitle>{L("Open hazards", "Hazard terbuka")}</CardTitle>
        <p id="hz-open" className="text-sm">{L(`${open.length} open, ${overdue.length} past the due date.`, `${open.length} terbuka, ${overdue.length} lewat batas waktu.`)}</p>
        {overdue.length > 0 && <ul className="list-disc pl-5 text-sm text-warning">{overdue.slice(0, 5).map((h: any) => <li key={h.id}>{h.location_code} · {h.description} · {L("due", "batas")} {h.due_date} · {h.owner}</li>)}</ul>}
      </Card>
    </div>
  );
}

type CF = { work_date: string; shift_code: string; remark: string; edit_reason: string } & Record<string, string>;

function CountsEntry({ info }: { info: PInfo }) {
  const { rows } = useRows<any>("ev_hse_day");
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const zero = Object.fromEntries(HSE_COUNTS.map((c: any) => [c.k, "0"]));
  const e = useEntry<CF>({
    tbl: "ev_hse_day",
    blank: () => ({ work_date: sticky.date || today(), shift_code: sticky.shift, remark: "", edit_reason: "", ...zero }) as CF,
    toRow: (f, base) => ({ ...base, work_date: f.work_date, shift_code: f.shift_code, ...Object.fromEntries(HSE_COUNTS.map((c: any) => [c.k, f[c.k].trim() === "" ? null : Number(f[c.k])])), remark: txt(f.remark) }),
    fromRow: r => ({ work_date: r.work_date, shift_code: r.shift_code, remark: r.remark ?? "", edit_reason: "", ...Object.fromEntries(HSE_COUNTS.map((c: any) => [c.k, String(r[c.k] ?? 0)])) }) as CF,
    check: (r, f, rec) => {
      const er: string[] = [], w: string[] = [];
      if (!r.shift_code) er.push(L("Pick the shift.", "Pilih shift."));
      for (const c of HSE_COUNTS as any[]) if (!intOk(f[c.k])) er.push(L(`${c.en}: enter a whole number, 0 or more.`, `${c.id}: isi bilangan bulat, 0 atau lebih.`));
      if (rows.some((x: any) => x.id !== rec?.id && x.work_date === r.work_date && x.shift_code === r.shift_code)) er.push(L("This date and shift already has HSE counts. Open them to change them.", "Tanggal dan shift ini sudah punya hitungan HSE. Buka untuk mengubahnya."));
      if (er.length) return { e: er, w };
      const hit = (HSE_COUNTS as any[]).filter(c => c.alert && r[c.k] > 0);
      if (hit.length) w.push(L(`${hit.map(c => c.en).join(", ")} above 0: report to the HSE officer and KTT now. The app does not send this alert.`, `${hit.map(c => c.id).join(", ")} di atas 0: laporkan ke HSE officer dan KTT sekarang. Aplikasi tidak mengirim peringatan ini.`));
      return { e: er, w };
    },
    done: r => `${r.work_date} ${r.shift_code}`,
    after: r => Object.assign(sticky, { date: r.work_date, shift: r.shift_code }),
  });
  const { f, set } = e;
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "shift", label: "Shift", type: "enum", get: r => r.shift_code },
    { k: "nm", label: "NM", type: "num", get: r => r.near_miss },
    { k: "inj", label: L("Injuries", "Cedera"), type: "num", get: r => (r.first_aid ?? 0) + (r.medical_treatment ?? 0) + (r.lost_time ?? 0) + (r.fatality ?? 0) },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  return <>
    <EntryCard id="f-hse" title={L("HSE daily counts", "Hitungan harian HSE")} addLabel={L("Add counts", "Tambah hitungan")} info={info} e={e}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={ev => set("work_date", ev.target.value)} /></Field>
        <Field label="Shift"><Select name="shift_code" required value={f.shift_code} onChange={ev => set("shift_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "shift").map((s: any) => <option key={s.code} value={s.code}>{s.label || s.code}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(HSE_COUNTS as any[]).map(c => <Field key={c.k} label={L(c.en, c.id)}><Input name={c.k} type="number" min="0" step="1" inputMode="numeric" required value={f[c.k]} onChange={ev => set(c.k, ev.target.value)} /></Field>)}
      </div>
      <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={ev => set("remark", ev.target.value)} /></Field>
    </EntryCard>
    <RecordList id="f:ev_hse_day" title={L("HSE daily counts", "Hitungan harian HSE")} rows={rows} cols={cols} sort={{ k: "work_date", dir: -1 }} onOpen={r => e.load(r)} canOpen={() => canPForm(info, "hse")} />
  </>;
}

type HF = { work_date: string; shift_code: string; location_code: string; asset_code: string; category: string; risk_level: string; description: string; action: string; owner: string; due_date: string; repair_status: string; remark: string; edit_reason: string };

function HazardEntry({ info, go, hazards }: { info: PInfo; go: (t: string) => void; hazards: any[] }) {
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const { rows: locs0 } = useRows<any>("pd_location", (l: any) => l.is_active !== false);
  const { rows: assets0 } = useRows<any>("pd_asset", (a: any) => a.is_active !== false);
  const locs = useMemo(() => az(locs0, (l: any) => l.location_code), [locs0]);
  const assets = useMemo(() => az(assets0, (a: any) => a.asset_code), [assets0]);
  const e = useEntry<HF>({
    tbl: "ev_hazard",
    blank: () => ({ work_date: sticky.date || today(), shift_code: sticky.shift, location_code: sticky.loc, asset_code: "", category: "", risk_level: "", description: "", action: "", owner: "", due_date: "", repair_status: "open", remark: "", edit_reason: "" }),
    toRow: (f, base) => ({ ...base, work_date: f.work_date, shift_code: f.shift_code, location_code: f.location_code, asset_code: f.asset_code || null, category: f.category, risk_level: f.risk_level, description: f.description.trim(), action: f.action.trim(), owner: f.owner.trim(), due_date: f.due_date || null, repair_status: f.repair_status, remark: txt(f.remark) }),
    fromRow: r => ({ work_date: r.work_date, shift_code: r.shift_code, location_code: r.location_code, asset_code: r.asset_code ?? "", category: r.category, risk_level: r.risk_level, description: r.description, action: r.action, owner: r.owner, due_date: r.due_date ?? "", repair_status: r.repair_status, remark: r.remark ?? "", edit_reason: "" }),
    check: r => {
      const er: string[] = [], w: string[] = [];
      if (!r.shift_code) er.push(L("Pick the shift.", "Pilih shift."));
      if (!r.location_code) er.push(L("Pick the location.", "Pilih lokasi."));
      if (!r.category) er.push(L("Pick the category.", "Pilih kategori."));
      if (!r.risk_level) er.push(L("Pick the risk level.", "Pilih tingkat risiko."));
      if (!r.description) er.push(L("Describe the hazard.", "Jelaskan hazard-nya."));
      if (!r.action) er.push(L("Enter the corrective action.", "Isi tindakan perbaikan."));
      if (!r.owner) er.push(L("Enter who owns the action.", "Isi penanggung jawab tindakan."));
      if (!r.due_date) er.push(L("Enter the due date.", "Isi batas waktu."));
      else if (r.due_date < r.work_date) er.push(L("The due date is before the report date.", "Batas waktu sebelum tanggal laporan."));
      if (er.length) return { e: er, w };
      if (["high", "extreme"].includes(r.risk_level) && r.repair_status === "open") w.push(L("High or extreme risk: tell the HSE officer and stop the work until it is controlled.", "Risiko tinggi atau ekstrem: beri tahu HSE officer dan hentikan pekerjaan sampai terkendali."));
      return { e: er, w };
    },
    done: r => `${r.location_code} · ${r.category}`,
    after: r => Object.assign(sticky, { date: r.work_date, shift: r.shift_code, loc: r.location_code }),
  });
  const { f, set } = e;
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "loc", label: L("Location", "Lokasi"), type: "text", get: r => r.location_code },
    { k: "risk", label: L("Risk", "Risiko"), type: "enum", get: r => r.risk_level, lab: v => lab(RISK_LEVELS, v) },
    { k: "desc", label: L("Hazard", "Hazard"), type: "text", get: r => r.description },
    { k: "due", label: L("Due", "Batas"), type: "date", get: r => r.due_date },
    { k: "repair", label: L("Repair", "Perbaikan"), type: "enum", get: r => r.repair_status, lab: v => lab(REPAIR_STATUS, v) },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  return <>
    <EntryCard id="f-hazard" title={L("Hazard report", "Laporan hazard")} addLabel={L("Add hazard", "Tambah hazard")} info={info} e={e}>
      {!locs.length && <div className="text-sm text-muted-foreground">{L("No location is set up yet.", "Belum ada lokasi.")} <button type="button" className="font-medium underline" onClick={() => go("settings")}>{L("Open Settings", "Buka Pengaturan")}</button></div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={ev => set("work_date", ev.target.value)} /></Field>
        <Field label="Shift"><Select name="shift_code" required value={f.shift_code} onChange={ev => set("shift_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "shift").map((s: any) => <option key={s.code} value={s.code}>{s.label || s.code}</option>)}</Select></Field>
        <Field label={L("Location", "Lokasi")}><Select name="location_code" required value={f.location_code} onChange={ev => set("location_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{locs.map((l: any) => <option key={l.location_code} value={l.location_code}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}</Select></Field>
        <Field label={L("Unit (optional)", "Unit (opsional)")}><Select name="asset_code" value={f.asset_code} onChange={ev => set("asset_code", ev.target.value)}><option value="">{L("None", "Tidak ada")}</option>{assets.map((a: any) => <option key={a.asset_code} value={a.asset_code}>{a.asset_code}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Category", "Kategori")}><Select name="category" required value={f.category} onChange={ev => set("category", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "hazard_category").map((c: any) => <option key={c.code} value={c.code}>{c.label || c.code}</option>)}</Select></Field>
        <Field label={L("Risk level", "Tingkat risiko")}><Select name="risk_level" required value={f.risk_level} onChange={ev => set("risk_level", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{RISK_LEVELS.map((x: any) => <option key={x.code} value={x.code}>{L(x.en, x.id)}</option>)}</Select></Field>
        <Field label={L("Due date", "Batas waktu")}><Input name="due_date" type="date" required value={f.due_date} onChange={ev => set("due_date", ev.target.value)} /></Field>
        <Field label={L("Repair status", "Status perbaikan")}><Select name="repair_status" value={f.repair_status} onChange={ev => set("repair_status", ev.target.value)}>{REPAIR_STATUS.map((x: any) => <option key={x.code} value={x.code}>{L(x.en, x.id)}</option>)}</Select></Field>
      </div>
      <Field label={L("Hazard", "Hazard")}><Textarea name="description" rows={2} required value={f.description} onChange={ev => set("description", ev.target.value)} /></Field>
      <Field label={L("Corrective action", "Tindakan perbaikan")}><Textarea name="action" rows={2} required value={f.action} onChange={ev => set("action", ev.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><Field label={L("Action owner", "Penanggung jawab")} className="col-span-2"><Input name="owner" required value={f.owner} onChange={ev => set("owner", ev.target.value)} /></Field></div>
      <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={ev => set("remark", ev.target.value)} /></Field>
    </EntryCard>
    <RecordList id="f:ev_hazard" title={L("Hazard reports", "Laporan hazard")} rows={hazards} cols={cols} sort={{ k: "work_date", dir: -1 }} onOpen={r => e.load(r)} canOpen={() => canPForm(info, "hse")} />
  </>;
}

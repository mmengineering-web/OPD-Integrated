"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select, Textarea } from "../ui/input";
import { Field, today, txt } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { az, fmtH, useRows, canPForm, type PInfo } from "@/lib/prod-boot";
import { statusLabel } from "./unit-form";
import { Pills } from "./settings-view";
import { EntryCard, Tile, intOk, listOpts, numOr, useEntry } from "./entry-kit";

// F09 Manpower and works. Manpower: staff headcount per date, shift, contractor and role (total excludes joiners and leavers,
// as in the Excel); operators named on F01 unit shifts are shown beside it. Works: construction progress per location and
// work item, with the equipment hours logged on construction at that place (F02).
type Mode = "manpower" | "works";
const sticky = { mode: "manpower" as Mode, date: "", shift: "", contractor: "", loc: "" };

export function ManpowerForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const [mode, setModeS] = useState<Mode>(sticky.mode);
  const setMode = (m: Mode) => { sticky.mode = m; setModeS(m); };
  return (
    <div className="enter flex flex-col gap-5">
      <Pills label={L("Row type", "Jenis baris")} cur={mode} on={k => setMode(k as Mode)} items={[["manpower", L("Manpower", "Manpower")], ["works", L("Works progress", "Progres pekerjaan")]]} />
      {mode === "manpower" ? <MpEntry info={info} go={go} /> : <WorksEntry info={info} go={go} />}
    </div>
  );
}

type MF = { work_date: string; shift_code: string; contractor_code: string; role_code: string; headcount: string; joiners: string; leavers: string; remark: string; edit_reason: string };

function MpEntry({ info, go }: { info: PInfo; go: (t: string) => void }) {
  const { rows } = useRows<any>("ev_manpower");
  const { rows: shifts } = useRows<any>("ev_unit_shift");
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const e = useEntry<MF>({
    tbl: "ev_manpower",
    blank: () => ({ work_date: sticky.date || today(), shift_code: sticky.shift, contractor_code: sticky.contractor, role_code: "", headcount: "", joiners: "0", leavers: "0", remark: "", edit_reason: "" }),
    toRow: (f, base) => ({ ...base, work_date: f.work_date, shift_code: f.shift_code, contractor_code: f.contractor_code, role_code: f.role_code, headcount: numOr(f.headcount), joiners: numOr(f.joiners) ?? 0, leavers: numOr(f.leavers) ?? 0, remark: txt(f.remark) }),
    fromRow: r => ({ work_date: r.work_date, shift_code: r.shift_code, contractor_code: r.contractor_code, role_code: r.role_code, headcount: String(r.headcount), joiners: String(r.joiners ?? 0), leavers: String(r.leavers ?? 0), remark: r.remark ?? "", edit_reason: "" }),
    check: (r, f, rec) => {
      const er: string[] = [], w: string[] = [];
      if (!r.shift_code) er.push(L("Pick the shift.", "Pilih shift."));
      if (!r.contractor_code) er.push(L("Pick the contractor.", "Pilih kontraktor."));
      if (!r.role_code) er.push(L("Pick the role.", "Pilih jabatan."));
      if (!intOk(f.headcount)) er.push(L("Headcount must be a whole number, 0 or more.", "Jumlah orang harus bilangan bulat, 0 atau lebih."));
      if (!intOk(f.joiners) || !intOk(f.leavers)) er.push(L("Joiners and leavers must be whole numbers, 0 or more.", "Masuk dan keluar harus bilangan bulat, 0 atau lebih."));
      if (rows.some((x: any) => x.id !== rec?.id && x.work_date === r.work_date && x.shift_code === r.shift_code && x.contractor_code === r.contractor_code && x.role_code === r.role_code)) er.push(L("This role already has a row for this date, shift and contractor. Open it to change it.", "Jabatan ini sudah ada untuk tanggal, shift dan kontraktor ini. Buka untuk mengubahnya."));
      if (er.length) return { e: er, w };
      const ops = operatorsOn(r);
      if (r.role_code === "OPERATOR" && r.headcount < ops) w.push(L(`${ops} operators are named on unit shifts (F01), more than the ${r.headcount} counted here.`, `${ops} operator tercatat di shift unit (F01), lebih dari ${r.headcount} yang dihitung di sini.`));
      return { e: er, w };
    },
    done: r => `${r.role_code} ${r.headcount}`,
    after: r => Object.assign(sticky, { date: r.work_date, shift: r.shift_code, contractor: r.contractor_code }),
  });
  const { f, set } = e;
  // operators named on F01 unit shifts for the same date, shift and contractor
  function operatorsOn(k: { work_date: string; shift_code: string; contractor_code: string }) {
    return new Set(shifts.filter((s: any) => s.work_date === k.work_date && s.shift_code === k.shift_code && s.contractor_code === k.contractor_code && s.operator_id).map((s: any) => s.operator_id)).size;
  }
  const day = rows.filter((r: any) => r.work_date === f.work_date && r.shift_code === f.shift_code);
  const byC = useMemo(() => { const m = new Map<string, { h: number; j: number; l: number }>(); for (const r of day) { const x = m.get(r.contractor_code) ?? { h: 0, j: 0, l: 0 }; x.h += r.headcount ?? 0; x.j += r.joiners ?? 0; x.l += r.leavers ?? 0; m.set(r.contractor_code, x); } return [...m.entries()].sort(); }, [day]);
  const roleLabel = (c: string) => lists.find((l: any) => l.list_key === "mp_role" && l.code === c)?.label ?? c;
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "shift", label: "Shift", type: "enum", get: r => r.shift_code },
    { k: "con", label: L("Contractor", "Kontraktor"), type: "enum", get: r => r.contractor_code },
    { k: "role", label: L("Role", "Jabatan"), type: "enum", get: r => r.role_code, lab: roleLabel },
    { k: "n", label: L("Headcount", "Jumlah"), type: "num", get: r => r.headcount },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  const noCon = !listOpts(lists, "contractor").length;
  return <>
    <EntryCard id="f-manpower" title={L("Manpower", "Manpower")} addLabel={L("Add row", "Tambah baris")} info={info} e={e}>
      {noCon && <div className="text-sm text-muted-foreground">{L("No contractor is set up yet.", "Belum ada kontraktor.")} <button type="button" className="font-medium underline" onClick={() => go("settings")}>{L("Open Settings", "Buka Pengaturan")}</button></div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={ev => set("work_date", ev.target.value)} /></Field>
        <Field label="Shift"><Select name="shift_code" required value={f.shift_code} onChange={ev => set("shift_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "shift").map((s: any) => <option key={s.code} value={s.code}>{s.label || s.code}</option>)}</Select></Field>
        <Field label={L("Contractor", "Kontraktor")}><Select name="contractor_code" required value={f.contractor_code} onChange={ev => set("contractor_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "contractor").map((c: any) => <option key={c.code} value={c.code}>{c.label || c.code}</option>)}</Select></Field>
        <Field label={L("Role", "Jabatan")}><Select name="role_code" required value={f.role_code} onChange={ev => set("role_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "mp_role").map((c: any) => <option key={c.code} value={c.code}>{c.label || c.code}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        <Field label={L("Headcount", "Jumlah orang")}><Input name="headcount" type="number" min="0" step="1" inputMode="numeric" required value={f.headcount} onChange={ev => set("headcount", ev.target.value)} /></Field>
        <Field label={L("Joiners", "Masuk")}><Input name="joiners" type="number" min="0" step="1" inputMode="numeric" value={f.joiners} onChange={ev => set("joiners", ev.target.value)} /></Field>
        <Field label={L("Leavers", "Keluar")}><Input name="leavers" type="number" min="0" step="1" inputMode="numeric" value={f.leavers} onChange={ev => set("leavers", ev.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-2" id="mp-live"><Tile label={L("Operators on unit shifts (F01)", "Operator di shift unit (F01)")} value={f.contractor_code && f.shift_code ? String(operatorsOn(f)) : "–"} /></div>
      <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={ev => set("remark", ev.target.value)} /></Field>
    </EntryCard>
    {byC.length > 0 && (
      <Card>
        <CardTitle>{L("Headcount this date and shift", "Jumlah orang tanggal dan shift ini")}</CardTitle>
        <div className="overflow-x-auto"><table id="mp-day" className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">{L("Contractor", "Kontraktor")}</th><th className="pr-3 text-right">{L("Total", "Total")}</th><th className="pr-3 text-right">{L("Joiners", "Masuk")}</th><th className="text-right">{L("Leavers", "Keluar")}</th></tr></thead>
          <tbody>{byC.map(([c, x]) => <tr key={c} className="border-t"><td className="py-1 pr-3">{c}</td><td className="pr-3 text-right font-medium tabular-nums">{x.h}</td><td className="pr-3 text-right tabular-nums">{x.j}</td><td className="text-right tabular-nums">{x.l}</td></tr>)}</tbody>
        </table></div>
      </Card>
    )}
    <RecordList id="f:ev_manpower" title={L("Manpower", "Manpower")} rows={rows} cols={cols} sort={{ k: "work_date", dir: -1 }} onOpen={r => e.load(r)} canOpen={() => canPForm(info, "manpower")} />
  </>;
}

type WF = { work_date: string; location_code: string; work_item: string; category: string; qty: string; uom: string; progress_pct: string; remark: string; edit_reason: string };

function WorksEntry({ info, go }: { info: PInfo; go: (t: string) => void }) {
  const { rows } = useRows<any>("ev_work_progress");
  const { rows: shifts } = useRows<any>("ev_unit_shift");
  const { rows: segs } = useRows<any>("ev_activity");
  const { rows: codes } = useRows<any>("pd_activity_code");
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const { rows: locs0 } = useRows<any>("pd_location", (l: any) => l.is_active !== false);
  const locs = useMemo(() => az(locs0, (l: any) => l.location_code), [locs0]);
  const prevOf = (r: { id?: string; work_date: string; location_code: string; work_item: string }) =>
    rows.filter((x: any) => x.id !== r.id && x.location_code === r.location_code && x.work_item.toLowerCase() === r.work_item.trim().toLowerCase() && x.work_date < r.work_date).sort((a: any, b: any) => (a.work_date < b.work_date ? 1 : -1))[0];
  const e = useEntry<WF>({
    tbl: "ev_work_progress",
    blank: () => ({ work_date: sticky.date || today(), location_code: sticky.loc, work_item: "", category: "", qty: "", uom: "", progress_pct: "", remark: "", edit_reason: "" }),
    toRow: (f, base) => ({ ...base, work_date: f.work_date, location_code: f.location_code, work_item: f.work_item.trim(), category: f.category, qty: numOr(f.qty), uom: txt(f.uom), progress_pct: numOr(f.progress_pct), remark: txt(f.remark) }),
    fromRow: r => ({ work_date: r.work_date, location_code: r.location_code, work_item: r.work_item, category: r.category, qty: r.qty != null ? String(r.qty) : "", uom: r.uom ?? "", progress_pct: String(r.progress_pct), remark: r.remark ?? "", edit_reason: "" }),
    check: (r, _f, rec) => {
      const er: string[] = [], w: string[] = [];
      if (!r.location_code) er.push(L("Pick the location.", "Pilih lokasi."));
      if (!r.work_item) er.push(L("Enter the work item.", "Isi item pekerjaan."));
      if (!r.category) er.push(L("Pick the category.", "Pilih kategori."));
      if (r.progress_pct == null || !(r.progress_pct >= 0 && r.progress_pct <= 100)) er.push(L("Progress must be between 0 and 100 %.", "Progres harus antara 0 dan 100 %."));
      if (r.qty != null && !(r.qty >= 0)) er.push(L("Quantity must be 0 or more.", "Volume harus 0 atau lebih."));
      if (rows.some((x: any) => x.id !== rec?.id && x.work_date === r.work_date && x.location_code === r.location_code && x.work_item.toLowerCase() === r.work_item.toLowerCase())) er.push(L("This work item already has a row on this date. Open it to change it.", "Item pekerjaan ini sudah ada di tanggal ini. Buka untuk mengubahnya."));
      if (er.length) return { e: er, w };
      const p = prevOf({ ...r, id: rec?.id });
      if (p && r.progress_pct < p.progress_pct) w.push(L(`Progress went down from ${p.progress_pct}% (${p.work_date}).`, `Progres turun dari ${p.progress_pct}% (${p.work_date}).`));
      return { e: er, w };
    },
    done: r => `${r.work_item} ${r.progress_pct}%`,
    after: r => Object.assign(sticky, { date: r.work_date, loc: r.location_code }),
  });
  const { f, set } = e;
  const prev = f.location_code && f.work_item.trim() ? prevOf({ id: e.rec?.id, work_date: f.work_date, location_code: f.location_code, work_item: f.work_item }) : null;
  // equipment hours logged on construction at this location on this date (F02)
  const constrH = useMemo(() => {
    if (!f.location_code) return null;
    const ids = new Set(shifts.filter((s: any) => s.work_date === f.work_date).map((s: any) => s.id));
    const cc = new Set(codes.filter((c: any) => c.produces === "construction").map((c: any) => c.code));
    return segs.filter((s: any) => ids.has(s.unit_shift_id) && s.location_code === f.location_code && cc.has(s.activity_code)).reduce((a: number, s: any) => a + (Date.parse(s.end_at) - Date.parse(s.start_at)) / 36e5, 0);
  }, [shifts, segs, codes, f.work_date, f.location_code]);
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "loc", label: L("Location", "Lokasi"), type: "text", get: r => r.location_code },
    { k: "item", label: L("Work item", "Item"), type: "text", get: r => r.work_item },
    { k: "cat", label: L("Category", "Kategori"), type: "enum", get: r => r.category },
    { k: "pct", label: "%", type: "num", get: r => r.progress_pct },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  return <>
    <EntryCard id="f-works" title={L("Works progress", "Progres pekerjaan")} addLabel={L("Add progress", "Tambah progres")} info={info} e={e}>
      {!locs.length && <div className="text-sm text-muted-foreground">{L("No location is set up yet.", "Belum ada lokasi.")} <button type="button" className="font-medium underline" onClick={() => go("settings")}>{L("Open Settings", "Buka Pengaturan")}</button></div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={ev => set("work_date", ev.target.value)} /></Field>
        <Field label={L("Location", "Lokasi")}><Select name="location_code" required value={f.location_code} onChange={ev => set("location_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{locs.map((l: any) => <option key={l.location_code} value={l.location_code}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}</Select></Field>
        <Field label={L("Work item", "Item pekerjaan")}><Input name="work_item" required value={f.work_item} onChange={ev => set("work_item", ev.target.value)} /></Field>
        <Field label={L("Category", "Kategori")}><Select name="category" required value={f.category} onChange={ev => set("category", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "work_category").map((c: any) => <option key={c.code} value={c.code}>{c.label || c.code}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        <Field label={L("Quantity (optional)", "Volume (opsional)")}><Input name="qty" type="number" min="0" step="0.01" inputMode="decimal" value={f.qty} onChange={ev => set("qty", ev.target.value)} /></Field>
        <Field label={L("Unit of measure", "Satuan")}><Input name="uom" placeholder="m, m³, m²" value={f.uom} onChange={ev => set("uom", ev.target.value)} /></Field>
        <Field label={L("Progress (%)", "Progres (%)")}><Input name="progress_pct" type="number" min="0" max="100" step="0.1" inputMode="decimal" required value={f.progress_pct} onChange={ev => set("progress_pct", ev.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-3 gap-2" id="works-live">
        <Tile label={L("Last progress", "Progres terakhir")} value={prev ? `${prev.progress_pct}% · ${prev.work_date}` : "–"} />
        <Tile label={L("Construction hours here (F02)", "Jam konstruksi di sini (F02)")} value={constrH != null ? fmtH(constrH) : "–"} />
      </div>
      <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={ev => set("remark", ev.target.value)} /></Field>
    </EntryCard>
    <RecordList id="f:ev_work_progress" title={L("Works progress", "Progres pekerjaan")} rows={rows} cols={cols} sort={{ k: "work_date", dir: -1 }} onOpen={r => e.load(r)} canOpen={() => canPForm(info, "manpower")} />
  </>;
}

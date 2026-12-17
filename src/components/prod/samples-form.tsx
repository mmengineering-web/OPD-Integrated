"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select, Textarea } from "../ui/input";
import { Field, today, txt } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { az, prod, useRows, canPForm, type PInfo } from "@/lib/prod-boot";
import { ASSAY_FIELDS, GRADE_CLASSES, SAMPLE_TYPES } from "@/lib/prod/defs.js";
import { statusLabel } from "./unit-form";
import { Pills } from "./settings-view";
import { EntryCard, Tile, intOk, listOpts, numOr, useEntry } from "./entry-kit";

// F06 Samples and lab. The sampler records the sample in the field (number, where, increments); the lab adds its result
// later as a separate assay row, so a submitted sample never has to be reopened. Waiting assay (WA) = samples with no assay.
type Mode = "sample" | "assay";
const sticky = { mode: "sample" as Mode, date: "", shift: "", loc: "", type: "GC" };
const typeLabel = (c: string) => { const t = SAMPLE_TYPES.find((x: any) => x.code === c); return t ? L(t.en, t.id) : c; };

export function SamplesForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const [mode, setModeS] = useState<Mode>(sticky.mode);
  const setMode = (m: Mode) => { sticky.mode = m; setModeS(m); };
  const { rows: samples } = useRows<any>("ev_sample");
  const { rows: assays } = useRows<any>("ev_assay");
  const { rows: settings } = useRows<any>("pd_setting");
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const waitDays = Number(settings.find((s: any) => s.key === "assay_wait_days")?.value ?? 3);
  const waiting = useMemo(() => (C ? C.waitingAssay(samples, assays, today(), waitDays) : []), [C, samples, assays, waitDays]);
  const late = waiting.filter((w: any) => w.late);

  return (
    <div className="enter flex flex-col gap-5">
      <Pills label={L("Sample row type", "Jenis baris sampel")} cur={mode} on={k => setMode(k as Mode)} items={[["sample", L("Sample", "Sampel")], ["assay", L("Lab result", "Hasil lab")]]} />
      {mode === "sample" ? <SampleEntry info={info} go={go} samples={samples} settings={settings} /> : <AssayEntry info={info} samples={samples} assays={assays} C={C} />}
      <Card>
        <CardTitle>{L("Waiting for assay", "Menunggu assay")}</CardTitle>
        <div className="grid grid-cols-3 gap-2" id="wa-tiles">
          <Tile label={L("Samples taken", "Sampel diambil")} value={String(samples.length)} />
          <Tile label={L("Waiting assay", "Menunggu assay")} value={String(waiting.length)} />
          <Tile label={L(`Over ${waitDays} days`, `Lebih dari ${waitDays} hari`)} value={String(late.length)} tone={late.length ? "warn" : undefined} />
        </div>
        {late.length > 0 && <p id="wa-late" className="text-sm text-warning">{L("Oldest waiting: ", "Paling lama menunggu: ")}{late.slice(0, 5).map((w: any) => `${w.sample_no} (${w.days} ${L("days", "hari")})`).join(", ")}</p>}
      </Card>
    </div>
  );
}

type SF = { work_date: string; shift_code: string; sample_no: string; sample_type: string; location_code: string; material_code: string; grade_class: string; increments: string; remark: string; edit_reason: string };

function SampleEntry({ info, go, samples, settings }: { info: PInfo; go: (t: string) => void; samples: any[]; settings: any[] }) {
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const { rows: locs0 } = useRows<any>("pd_location", (l: any) => l.is_active !== false && ["pit", "block", "bench", "stockpile"].includes(l.kind));
  const locs = useMemo(() => az(locs0, (l: any) => l.location_code), [locs0]);
  const minInc = Number(settings.find((s: any) => s.key === "gc_min_increments")?.value ?? 10);
  const e = useEntry<SF>({
    tbl: "ev_sample",
    blank: () => ({ work_date: sticky.date || today(), shift_code: sticky.shift, sample_no: "", sample_type: sticky.type, location_code: sticky.loc, material_code: "", grade_class: "", increments: "", remark: "", edit_reason: "" }),
    toRow: (f, base) => ({ ...base, work_date: f.work_date, shift_code: f.shift_code, sample_no: f.sample_no.trim().toUpperCase(), sample_type: f.sample_type, location_code: f.location_code, material_code: f.material_code || null, grade_class: f.grade_class || null, increments: f.increments.trim() === "" ? null : Number(f.increments), remark: txt(f.remark) }),
    fromRow: r => ({ work_date: r.work_date, shift_code: r.shift_code, sample_no: r.sample_no, sample_type: r.sample_type, location_code: r.location_code, material_code: r.material_code ?? "", grade_class: r.grade_class ?? "", increments: r.increments != null ? String(r.increments) : "", remark: r.remark ?? "", edit_reason: "" }),
    check: (r, f, rec) => {
      const er: string[] = [], w: string[] = [];
      if (!r.shift_code) er.push(L("Pick the shift.", "Pilih shift."));
      if (!r.sample_no) er.push(L("Enter the sample number.", "Isi nomor sampel."));
      else if (samples.some((s: any) => s.id !== rec?.id && String(s.sample_no).toUpperCase() === r.sample_no)) er.push(L(`Sample number ${r.sample_no} is already used.`, `Nomor sampel ${r.sample_no} sudah dipakai.`));
      if (!r.location_code) er.push(L("Pick where the sample was taken (block or stockpile).", "Pilih lokasi pengambilan sampel (blok atau stockpile)."));
      if (!intOk(f.increments) || Number(f.increments) < 1) er.push(L("Increments must be a whole number, 1 or more.", "Increment harus bilangan bulat, 1 atau lebih."));
      if (er.length) return { e: er, w };
      if (r.increments < minInc) w.push(L(`${r.increments} increments is below the sampling plan (${minInc}).`, `${r.increments} increment di bawah rencana sampling (${minInc}).`));
      return { e: er, w };
    },
    done: r => r.sample_no,
    after: r => Object.assign(sticky, { date: r.work_date, shift: r.shift_code, loc: r.location_code, type: r.sample_type }),
  });
  const { f, set } = e;
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "no", label: L("Sample no.", "No. sampel"), type: "text", get: r => r.sample_no },
    { k: "type", label: L("Type", "Jenis"), type: "enum", get: r => r.sample_type, lab: typeLabel },
    { k: "loc", label: L("Location", "Lokasi"), type: "text", get: r => r.location_code },
    { k: "inc", label: L("Incr.", "Incr."), type: "num", get: r => r.increments },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  return <>
    <EntryCard id="f-sample" title={L("Sample", "Sampel")} addLabel={L("Add sample", "Tambah sampel")} info={info} e={e}>
      {!locs.length && <div className="text-sm text-muted-foreground">{L("No pit, block or stockpile is set up yet.", "Belum ada pit, blok atau stockpile.")} <button type="button" className="font-medium underline" onClick={() => go("settings")}>{L("Open Settings", "Buka Pengaturan")}</button></div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={ev => set("work_date", ev.target.value)} /></Field>
        <Field label="Shift"><Select name="shift_code" required value={f.shift_code} onChange={ev => set("shift_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{listOpts(lists, "shift").map((s: any) => <option key={s.code} value={s.code}>{s.label || s.code}</option>)}</Select></Field>
        <Field label={L("Sample number", "Nomor sampel")}><Input name="sample_no" required value={f.sample_no} onChange={ev => set("sample_no", ev.target.value)} /></Field>
        <Field label={L("Type", "Jenis")}><Select name="sample_type" value={f.sample_type} onChange={ev => set("sample_type", ev.target.value)}>{SAMPLE_TYPES.map((t: any) => <option key={t.code} value={t.code}>{L(t.en, t.id)}</option>)}</Select></Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Taken at", "Diambil di")}><Select name="location_code" required value={f.location_code} onChange={ev => set("location_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{locs.map((l: any) => <option key={l.location_code} value={l.location_code}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}</Select></Field>
        <Field label="Material"><Select name="material_code" value={f.material_code} onChange={ev => set("material_code", ev.target.value)}><option value="">{L("Not set", "Tidak diisi")}</option>{listOpts(lists, "material").map((m: any) => <option key={m.code} value={m.code}>{m.label || m.code}</option>)}</Select></Field>
        <Field label={L("Grade class", "Kelas kadar")}><Select name="grade_class" value={f.grade_class} onChange={ev => set("grade_class", ev.target.value)}><option value="">{L("Not set", "Tidak diisi")}</option>{GRADE_CLASSES.map((g: string) => <option key={g} value={g}>{g}</option>)}</Select></Field>
        <Field label={L("Increments", "Increment")}><Input name="increments" type="number" min="1" step="1" inputMode="numeric" required value={f.increments} onChange={ev => set("increments", ev.target.value)} /></Field>
      </div>
      <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={ev => set("remark", ev.target.value)} /></Field>
    </EntryCard>
    <RecordList id="f:ev_sample" title={L("Samples", "Sampel")} rows={samples} cols={cols} sort={{ k: "work_date", dir: -1 }} onOpen={r => e.load(r)} canOpen={() => canPForm(info, "samples")} />
  </>;
}

type AF = { sample_id: string; work_date: string; moisture_pct: string; ni_pct: string; fe_pct: string; co_pct: string; mgo_pct: string; sio2_pct: string; remark: string; edit_reason: string };

function AssayEntry({ info, samples, assays, C }: { info: PInfo; samples: any[]; assays: any[]; C: any }) {
  const byId = useMemo(() => new Map(samples.map((s: any) => [s.id, s])), [samples]);
  const e = useEntry<AF>({
    tbl: "ev_assay",
    blank: () => ({ sample_id: "", work_date: today(), moisture_pct: "", ni_pct: "", fe_pct: "", co_pct: "", mgo_pct: "", sio2_pct: "", remark: "", edit_reason: "" }),
    toRow: (f, base) => ({ ...base, sample_id: f.sample_id, work_date: f.work_date, ...Object.fromEntries(ASSAY_FIELDS.map(([k]: any) => [k, numOr((f as any)[k])])), remark: txt(f.remark) }),
    fromRow: r => ({ sample_id: r.sample_id, work_date: r.work_date, ...Object.fromEntries(ASSAY_FIELDS.map(([k]: any) => [k, r[k] != null ? String(r[k]) : ""])), remark: r.remark ?? "", edit_reason: "" }) as AF,
    check: (r, _f, rec) => {
      const er: string[] = [], w: string[] = [];
      const s = byId.get(r.sample_id);
      if (!s) er.push(L("Pick the sample.", "Pilih sampel."));
      else if (r.work_date < s.work_date) er.push(L(`The assay date is before the sample date (${s.work_date}).`, `Tanggal assay sebelum tanggal sampel (${s.work_date}).`));
      if (s && assays.some((a: any) => a.id !== rec?.id && a.sample_id === r.sample_id)) er.push(L(`Sample ${s.sample_no} already has a lab result.`, `Sampel ${s.sample_no} sudah punya hasil lab.`));
      for (const [k, lab] of ASSAY_FIELDS as any) if (r[k] != null && !(r[k] >= 0 && r[k] <= 100)) er.push(L(`${lab} must be between 0 and 100 %.`, `${lab} harus antara 0 dan 100 %.`));
      if (r.ni_pct == null && r.fe_pct == null && r.moisture_pct == null) er.push(L("Enter at least Ni, Fe or moisture. Leave a value empty when it was not measured.", "Isi minimal Ni, Fe atau kadar air. Kosongkan nilai yang tidak diukur."));
      if (er.length) return { e: er, w };
      const aw = C ? C.assayWarnings(r) : [];
      if (aw.includes("ni_high")) w.push(L(`Ni ${r.ni_pct}% is above 4%. Check the result.`, `Ni ${r.ni_pct}% di atas 4%. Cek hasilnya.`));
      if (aw.includes("moisture_range")) w.push(L(`Moisture ${r.moisture_pct}% is outside 15 to 50%.`, `Kadar air ${r.moisture_pct}% di luar 15 sampai 50%.`));
      return { e: er, w };
    },
    done: r => byId.get(r.sample_id)?.sample_no ?? "",
  });
  const { f, set } = e;
  const done = new Set(assays.filter((a: any) => a.id !== e.rec?.id).map((a: any) => a.sample_id));
  const open = az(samples.filter((s: any) => !done.has(s.id)), (s: any) => s.sample_no);
  const siMg = numOr(f.sio2_pct) != null && Number(f.mgo_pct) > 0 ? Math.round((Number(f.sio2_pct) / Number(f.mgo_pct)) * 100) / 100 : null;
  const cols: Col[] = [
    { k: "work_date", label: L("Assay date", "Tgl assay"), type: "date", get: r => r.work_date },
    { k: "no", label: L("Sample no.", "No. sampel"), type: "text", get: r => byId.get(r.sample_id)?.sample_no ?? "" },
    { k: "ni", label: "Ni %", type: "num", get: r => r.ni_pct },
    { k: "fe", label: "Fe %", type: "num", get: r => r.fe_pct },
    { k: "mc", label: "MC %", type: "num", get: r => r.moisture_pct },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];
  return <>
    <EntryCard id="f-assay" title={L("Lab result", "Hasil lab")} addLabel={L("Add result", "Tambah hasil")} info={info} e={e}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label={L("Sample", "Sampel")} className="col-span-2"><Select name="sample_id" required value={f.sample_id} onChange={ev => set("sample_id", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{open.map((s: any) => <option key={s.id} value={s.id}>{s.sample_no} · {s.location_code} · {s.work_date}</option>)}</Select></Field>
        <Field label={L("Assay date", "Tanggal assay")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={ev => set("work_date", ev.target.value)} /></Field>
      </div>
      {!open.length && !e.isEdit && <div className="text-sm text-muted-foreground">{L("Every sample already has a result. Add the sample first.", "Semua sampel sudah punya hasil. Tambahkan sampel dulu.")}</div>}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {(ASSAY_FIELDS as any).map(([k, lab]: [keyof AF, string]) => <Field key={k} label={`${lab} %`}><Input name={k} type="number" min="0" max="100" step="0.01" inputMode="decimal" value={f[k]} onChange={ev => set(k, ev.target.value)} /></Field>)}
      </div>
      <div className="grid grid-cols-3 gap-2"><Tile label={L("Si/MgO (calculated)", "Si/MgO (dihitung)")} value={siMg != null ? String(siMg) : "–"} /></div>
      <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={ev => set("remark", ev.target.value)} /></Field>
    </EntryCard>
    <RecordList id="f:ev_assay" title={L("Lab results", "Hasil lab")} rows={assays} cols={cols} sort={{ k: "work_date", dir: -1 }} onOpen={r => e.load(r)} canOpen={() => canPForm(info, "samples")} />
  </>;
}

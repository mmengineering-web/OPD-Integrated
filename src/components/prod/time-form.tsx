"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select, Textarea } from "../ui/input";
import { Field, Msgs, txt } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { dataChanged, prod, useRows, atShiftTime, hhmm, fmtH, fmtPct, activityLabel, CAT_LABEL, canPForm, type PInfo } from "@/lib/prod-boot";
import { takeEditing } from "@/lib/editing";
import { editable, statusLabel } from "./unit-form";
import { cn } from "@/lib/utils";

// F02 Time log: what the unit did, when and where. Segments of one unit shift never overlap and stay inside the shift.
// The figures on top (E, D, B, X, PA, MA, UA, EU) move while the foreman types; nothing is typed twice.
type F = { from: string; to: string; dur: string; activity_code: string; location_code: string; breakdown_note: string; remark: string };
const blank: F = { from: "", to: "", dur: "", activity_code: "", location_code: "", breakdown_note: "", remark: "" };
const mm = (t: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : null; };
const back = (n: number) => `${String(Math.floor(((n % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String(((n % 60) + 60) % 60).padStart(2, "0")}`;
const last = { id: (() => { try { return localStorage.getItem("prod_last_shift") || ""; } catch { return ""; } })() };
const keep = (id: string) => { last.id = id; try { localStorage.setItem("prod_last_shift", id); } catch {} };

export function TimeForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const toast = useToast(), ask = useConfirm();
  const { rows: shifts } = useRows<any>("ev_unit_shift");
  const { rows: allSegs } = useRows<any>("ev_activity");
  const { rows: codes } = useRows<any>("pd_activity_code", (c: any) => c.is_active);
  const { rows: locs } = useRows<any>("pd_location", (c: any) => c.is_active);
  const { rows: settings } = useRows<any>("pd_setting");
  const [P, setP] = useState<any>(null);
  const [sel, setSel] = useState<string>(last.id);
  const [rec, setRec] = useState<any | null>(null);
  const [f, setF] = useState<F>(blank);
  const [errors, setErrors] = useState<string[]>([]);
  const [warns, setWarns] = useState<string[]>([]);
  useEffect(() => { prod().then(setP); }, []);
  useEffect(() => { const p = takeEditing("time_shift"); if (p) { setSel(p.id); keep(p.id); } }, []);

  // after a reload, open the most recent unit shift instead of an empty selector
  useEffect(() => {
    if (shifts.length && !shifts.some((s: any) => s.id === sel)) { const n = [...shifts].sort((a: any, b: any) => String(b.shift_start).localeCompare(String(a.shift_start)))[0]; setSel(n.id); }
  }, [shifts, sel]);
  const shift = shifts.find((s: any) => s.id === sel) ?? null;
  const segs = useMemo(() => allSegs.filter((x: any) => x.unit_shift_id === sel), [allSegs, sel]);
  const cmap = useMemo(() => new Map(codes.map((c: any) => [c.code, c])), [codes]);
  const C = P?.C, defs = P?.defs;
  const hm = Number(settings.find((s: any) => s.key === "hm_tolerance_pct")?.value ?? 10) / 100;
  const cov = Number(settings.find((s: any) => s.key === "coverage_tolerance_pct")?.value ?? 5) / 100;

  const calc = useMemo(() => {
    if (!C || !shift) return null;
    const h = C.unitShiftHours(shift, segs, codes);
    return { h, a: C.availability(h), cov: C.checkCoverage(h, cov), hm: C.checkHourMeter(h, hm), problems: C.segmentProblems(shift, segs) };
  }, [C, shift, segs, codes, hm, cov]);

  // next segment starts where the last one ended
  useEffect(() => {
    if (!C || !shift || rec) return;
    setF(p => ({ ...blank, from: hhmm(C.nextStart(shift, segs)), activity_code: p.activity_code && cmap.has(p.activity_code) ? p.activity_code : "" }));
  }, [C, sel, shift?.id, segs.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof F>(k: K, v: F[K]) => setF(p => ({ ...p, [k]: v }));
  const setDur = (v: string) => setF(p => { const n = { ...p, dur: v }, d = Number(v), a = mm(n.from); if (d > 0 && a != null) n.to = back(a + Math.round(d)); return n; });
  const setTime = (k: "from" | "to", v: string) => setF(p => { const n = { ...p, [k]: v }; const a = mm(n.from), b = mm(n.to); n.dur = a != null && b != null ? String(((b - a) + 1440) % 1440 || "") : ""; return n; });

  const code = cmap.get(f.activity_code) as any;
  const grouped = useMemo(() => ["E", "D", "B", "X"].map(cat => ({ cat, items: codes.filter((c: any) => c.category === cat).sort((a: any, b: any) => a.code.localeCompare(b.code)) })).filter(g => g.items.length), [codes]);
  const locOf = (c: string) => locs.find((l: any) => l.location_code === c);
  const lockedByStatus = !!shift && !editable(info, shift);

  function build(): any {
    return {
      ...(rec ?? { id: crypto.randomUUID(), client_id: crypto.randomUUID(), is_deleted: false, created_at: new Date().toISOString() }),
      unit_shift_id: sel, start_at: atShiftTime(shift.shift_start, f.from), end_at: atShiftTime(shift.shift_start, f.to), activity_code: f.activity_code,
      location_code: f.location_code || null, breakdown_note: txt(f.breakdown_note), remark: txt(f.remark), work_item: null,
    };
  }
  async function save() {
    if (!shift || !C) return;
    const r = build(), e: string[] = [], w: string[] = [];
    if (!f.from || !f.to) e.push(L("From and To are required.", "Dari dan Sampai wajib diisi."));
    if (!f.activity_code) e.push(L("Pick an activity.", "Pilih aktivitas."));
    if (code?.needs_location && !f.location_code) e.push(L(`Location is required for ${code.label}.`, `Lokasi wajib untuk ${code.label}.`));
    if (code?.category === "B" && !f.breakdown_note.trim()) e.push(L("Say what failed (breakdown note).", "Tulis apa yang rusak (catatan breakdown)."));
    if (!e.length) {
      if (new Date(r.end_at) <= new Date(r.start_at)) e.push(L("To must be after From.", "Sampai harus setelah Dari."));
      const probs = C.segmentProblems(shift, [...segs.filter((x: any) => x.id !== r.id), r]);
      if (probs.some((p: any) => p.kind === "outside")) e.push(L("The activity must be inside the shift time.", "Aktivitas harus di dalam jam shift."));
      if (probs.some((p: any) => p.kind === "overlap")) e.push(L("This overlaps another activity of the same unit.", "Tumpang tindih dengan aktivitas lain unit ini."));
    }
    if (code?.category === "B" && shift && locOf(f.location_code)?.kind === "pit") w.push(L("Breakdown inside the pit: check the location.", "Breakdown di dalam pit: cek lokasinya."));
    setErrors(e); setWarns(w);
    if (e.length) return;
    const { D } = await prod();
    await D.saveRecord("ev_activity", r);
    dataChanged(); toast(L("Saved on this device", "Tersimpan di perangkat"));
    setRec(null); setF({ ...blank, from: f.to, activity_code: f.activity_code });
  }
  async function remove() {
    if (!rec || !await ask(L("Delete this activity?", "Hapus aktivitas ini?"), { title: L("Delete data?", "Hapus data?"), ok: L("Delete", "Hapus"), danger: true })) return;
    const { D } = await prod();
    await D.saveRecord("ev_activity", { ...rec, is_deleted: true });
    dataChanged(); toast(L("Deleted", "Dihapus")); setRec(null); setF({ ...blank, from: hhmm(C.nextStart(shift, segs.filter((x: any) => x.id !== rec.id))) });
  }
  const open = (r: any) => { setRec(r); setErrors([]); setWarns([]); setF({ from: hhmm(r.start_at), to: hhmm(r.end_at), dur: "", activity_code: r.activity_code, location_code: r.location_code ?? "", breakdown_note: r.breakdown_note ?? "", remark: r.remark ?? "" }); window.scrollTo({ top: 0, behavior: "smooth" }); };

  const label = (s: any) => `${s.work_date} · ${s.shift_code} · ${s.asset_code} · ${statusLabel(s.status)}`;
  const sortedShifts = [...shifts].sort((a: any, b: any) => (a.work_date < b.work_date ? 1 : a.work_date > b.work_date ? -1 : a.asset_code.localeCompare(b.asset_code)));
  const cols: Col[] = [
    { k: "from", label: L("From", "Dari"), type: "text", get: r => r.start_at, show: r => hhmm(r.start_at) },
    { k: "to", label: L("To", "Sampai"), type: "text", get: r => r.end_at, show: r => hhmm(r.end_at) },
    { k: "h", label: L("Hours", "Jam"), type: "num", get: r => (new Date(r.end_at).getTime() - new Date(r.start_at).getTime()) / 36e5, show: r => fmtH((new Date(r.end_at).getTime() - new Date(r.start_at).getTime()) / 36e5) },
    { k: "act", label: L("Activity", "Aktivitas"), type: "enum", get: r => r.activity_code, lab: v => (cmap.get(v) ? `${v} · ${activityLabel(cmap.get(v), defs)}` : v) },
    { k: "cat", label: L("Cat.", "Kat."), type: "enum", get: r => (cmap.get(r.activity_code) as any)?.category ?? "?" },
    { k: "loc", label: L("Location", "Lokasi"), type: "text", get: r => r.location_code },
  ];

  const k = (label: string, value: string, tone?: "ok" | "warn" | "bad") => (
    <div className={cn("rounded-lg border px-3 py-2", tone === "warn" ? "border-[var(--warning-border)] bg-[var(--warning-bg)]" : tone === "bad" ? "border-[var(--danger-border)] bg-[var(--danger-bg)]" : "bg-card")}><div className="text-xs text-muted-foreground">{label}</div><div className={cn("text-lg font-semibold tabular-nums", tone === "bad" && "text-danger")}>{value}</div></div>
  );
  // availability figures under the site target are shown red
  const tgt = (key: string, def: number) => Number(settings.find((s: any) => s.key === key)?.value ?? def);
  const kpi = (label: string, v: number | null | undefined, key: string, def: number) => k(label, fmtPct(v as any), v != null && !isNaN(v as number) && (v as number) < tgt(key, def) ? "bad" : undefined);
  const dis = lockedByStatus;
  return (
    <div className="enter flex flex-col gap-5">
      <Card>
        <CardTitle>{L("Time log", "Log waktu")}</CardTitle>
        <Field label={L("Unit shift", "Shift unit")}>
          <Select name="unit_shift" value={sel} onChange={e => { setSel(e.target.value); keep(e.target.value); setRec(null); setErrors([]); }}>
            <option value="">{L("Select a unit shift", "Pilih shift unit")}</option>
            {sortedShifts.map((s: any) => <option key={s.id} value={s.id}>{label(s)}</option>)}
          </Select>
        </Field>
        {!shifts.length && <div className="text-sm text-muted-foreground">{L("No unit shifts yet.", "Belum ada shift unit.")} <button type="button" className="font-medium underline" onClick={() => go("unit")}>{L("Create one in Unit shift", "Buat di Shift unit")}</button></div>}
        {shift && (
          <div className="text-sm text-muted-foreground">{hhmm(shift.shift_start)} – {hhmm(shift.shift_end)} · {fmtH((new Date(shift.shift_end).getTime() - new Date(shift.shift_start).getTime()) / 36e5)} h
            {shift.hm_start != null && shift.hm_end != null ? ` · HM ${shift.hm_start} → ${shift.hm_end}` : ""}</div>
        )}
        {calc && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8" aria-live="polite" id="kpi">
            {k(L("Effective (E)", "Efektif (E)"), fmtH(calc.h.e_h))}{k("Delay (D)", fmtH(calc.h.d_h))}{k("Breakdown (B)", fmtH(calc.h.b_h))}{k(L("Not sched. (X)", "Tdk jadwal (X)"), fmtH(calc.h.x_h))}
            {kpi("PA", calc.a.pa, "pa_target_pct", 90)}{kpi("MA", calc.a.ma, "ma_target_pct", 85)}{kpi("UA", calc.a.ua, "ua_target_pct", 80)}{kpi("EU", calc.a.eu, "eu_target_pct", 70)}
          </div>
        )}
        {calc && (
          <div className="flex flex-col gap-1.5 text-sm">
            <div className={cn(calc.cov.flag === "WARN" ? "text-warning" : "text-muted-foreground")}>{calc.cov.flag === "WARN" ? L(`${fmtH(calc.cov.unlogged_h)} h of the shift is not logged yet.`, `${fmtH(calc.cov.unlogged_h)} jam shift belum tercatat.`) : L("Shift time is covered.", "Waktu shift sudah terisi.")}</div>
            {calc.hm.flag === "WARN" && <div className="text-warning">{L(`Hour meter ran ${fmtH(calc.h.hm_delta)} h, engine hours logged ${fmtH(calc.h.engine_h)} h.`, `Hour meter jalan ${fmtH(calc.h.hm_delta)} jam, jam mesin tercatat ${fmtH(calc.h.engine_h)} jam.`)}</div>}
            {calc.hm.flag === "NO METER" && <div className="text-muted-foreground">{L("Hour meter not entered yet.", "Hour meter belum diisi.")}</div>}
            {calc.h.unknown.length > 0 && <div className="text-danger">{L("Unknown activity code in this log:", "Kode aktivitas tidak dikenal di log ini:")} {[...new Set(calc.h.unknown as string[])].join(", ")}</div>}
          </div>
        )}
      </Card>

      {shift && (
        <form onSubmit={e => { e.preventDefault(); save(); }} autoComplete="off" id="f-time">
          <Card>
            <CardTitle>{rec ? L("Edit activity", "Ubah aktivitas") : L("Add activity", "Tambah aktivitas")}</CardTitle>
            {dis && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("This unit shift is already submitted. Ask your supervisor to return it before you change the log.", "Shift unit ini sudah dikirim. Minta atasan mengembalikannya sebelum log diubah.")}</div>}
            <fieldset disabled={dis} className="flex min-w-0 flex-col gap-4">
              <div className="grid grid-cols-3 gap-3">
                <Field label={L("From", "Dari")}><Input name="from" type="time" required value={f.from} onChange={e => setTime("from", e.target.value)} /></Field>
                <Field label={L("To", "Sampai")}><Input name="to" type="time" required value={f.to} onChange={e => setTime("to", e.target.value)} /></Field>
                <Field label={L("Duration (min)", "Durasi (menit)")}><Input name="dur" type="number" min="1" max="1440" inputMode="numeric" placeholder={L("or fill this", "atau isi ini")} value={f.dur} onChange={e => setDur(e.target.value)} /></Field>
              </div>
              <Field label={L("Activity", "Aktivitas")}>
                <Select name="activity_code" required value={f.activity_code} onChange={e => set("activity_code", e.target.value)}>
                  <option value="">{L("Select", "Pilih")}</option>
                  {grouped.map(g => <optgroup key={g.cat} label={`${g.cat} · ${CAT_LABEL(g.cat)}`}>{g.items.map((c: any) => <option key={c.code} value={c.code}>{c.code} · {activityLabel(c, defs)}</option>)}</optgroup>)}
                </Select>
              </Field>
              {(code?.needs_location || f.location_code) && (
                <Field label={L("Location", "Lokasi") + (code?.needs_location ? " *" : "")}>
                  <Select name="location_code" value={f.location_code} onChange={e => set("location_code", e.target.value)}>
                    <option value="">{L("Select", "Pilih")}</option>{locs.map((l: any) => <option key={l.location_code} value={l.location_code}>{l.location_code} · {l.name}</option>)}
                  </Select>
                </Field>
              )}
              {code?.category === "B" && <Field label={L("What failed *", "Apa yang rusak *")}><Textarea name="breakdown_note" rows={2} value={f.breakdown_note} onChange={e => set("breakdown_note", e.target.value)} /></Field>}
              <Field label={L("Remarks", "Catatan")}><Input name="remark" value={f.remark} onChange={e => set("remark", e.target.value)} /></Field>
            </fieldset>
            <Msgs errors={errors} warns={warns} />
            {!dis && (
              <div className="flex flex-wrap gap-3">
                <button type="submit" id="b-save" className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{L("Save", "Simpan")}</button>
                {rec && <button type="button" onClick={() => { setRec(null); setErrors([]); setF({ ...blank, from: hhmm(C.nextStart(shift, segs)) }); }} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{L("Cancel", "Batal")}</button>}
                {rec && <button type="button" onClick={remove} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md bg-destructive px-5 text-base font-medium text-destructive-foreground">{L("Delete", "Hapus")}</button>}
              </div>
            )}
          </Card>
        </form>
      )}
      {shift && <RecordList id={`f:ev_activity:${sel}`} title={L("Activities of this shift", "Aktivitas shift ini")} rows={[...segs].sort((a: any, b: any) => (a.start_at < b.start_at ? -1 : 1))} cols={cols}
        onOpen={open} canOpen={() => canPForm(info, "time") && !dis} empty={L("Nothing logged yet.", "Belum ada yang dicatat.")} />}
    </div>
  );
}

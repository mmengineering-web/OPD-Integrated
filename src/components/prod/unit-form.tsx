"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select, Textarea } from "../ui/input";
import { Field, Msgs, today, num, txt } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { az, dataChanged, prod, useRows, toIso, hhmm, fmtH, canPForm, type PInfo } from "@/lib/prod-boot";
import { takeEditing, setEditing } from "@/lib/editing";

// F01 Unit shift: one record per unit per shift, with hour meter. The time log (F02) hangs under it.
type F = { work_date: string; shift_code: string; contractor_code: string; foreman_id: string; asset_code: string; operator_id: string; start: string; end: string; hm_start: string; hm_end: string; remark: string; edit_reason: string };
const last = { date: "", shift: "", contractor: "", foreman: "" };   // survives tab switches
export const statusLabel = (s: string) => ({ draft: L("Draft", "Draft"), submitted: L("Submitted", "Terkirim"), checked: L("Checked", "Dicek"), approved: L("Approved", "Disetujui"), returned: L("Returned", "Dikembalikan") }[s] ?? s);
export const editable = (info: PInfo, r: any) => info.can_admin || !r || ["draft", "returned"].includes(r.status);

export function UnitForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const toast = useToast(), ask = useConfirm();
  const { rows: shifts } = useRows<any>("ev_unit_shift");
  const { rows: segs } = useRows<any>("ev_activity");
  const { rows: assets0 } = useRows<any>("pd_asset", (a: any) => a.is_active);
  const { rows: foremen0 } = useRows<any>("pd_foreman", (a: any) => a.is_active);
  const { rows: ops0 } = useRows<any>("pd_operator", (a: any) => a.is_active);
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const { rows: settings } = useRows<any>("pd_setting");
  const [rec, setRec] = useState<any | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [f, setF] = useState<F>({ work_date: last.date || today(), shift_code: last.shift, contractor_code: last.contractor, foreman_id: last.foreman, asset_code: "", operator_id: "", start: "", end: "", hm_start: "", hm_end: "", remark: "", edit_reason: "" });
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const isEdit = !!rec;
  const set = <K extends keyof F>(k: K, v: F[K]) => setF(p => ({ ...p, [k]: v }));

  const assets = useMemo(() => az(assets0, (a: any) => a.asset_code), [assets0]);
  const foremen = useMemo(() => az(foremen0, (a: any) => a.full_name ?? ""), [foremen0]);
  const ops = useMemo(() => az(ops0, (a: any) => a.full_name ?? ""), [ops0]);
  const contractors = az(lists.filter(l => l.list_key === "contractor"), (l: any) => l.label || l.code), shiftList = az(lists.filter(l => l.list_key === "shift"), (l: any) => l.label || l.code);
  const st = (k: string) => settings.find((s: any) => s.key === k)?.value;
  const asset = assets.find((a: any) => a.asset_code === f.asset_code);
  // hour meter run against the shift length (a shift past midnight wraps to the next day)
  const runH = f.hm_start !== "" && f.hm_end !== "" ? Number(f.hm_end) - Number(f.hm_start) : null;
  const shiftH = f.start && f.end ? (() => { const [a, b] = [f.start, f.end].map(t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; }); return ((b - a + 1440) % 1440 || 1440) / 60; })() : null;
  const runWarn = runH != null && runH <= 24 && shiftH != null && runH > shiftH ? L(`Hour meter ran ${fmtH(runH)} h, longer than the ${fmtH(shiftH)} h shift. Check the start and end readings.`, `Hour meter jalan ${fmtH(runH)} jam, lebih lama dari shift ${fmtH(shiftH)} jam. Cek angka awal dan akhir.`) : "";

  // default times from the shift setting; a new unit shift starts with the previous hour meter of the same unit
  useEffect(() => {
    if (isEdit || !f.shift_code) return;
    const s = st(`shift_${f.shift_code}_start`), h = Number(st(`shift_${f.shift_code}_hours`) ?? st("default_shift_hours") ?? 12);
    if (!s) return;
    const [hh, mm] = s.split(":").map(Number), e = new Date(2000, 0, 1, hh, mm + Math.round(h * 60));
    setF(p => ({ ...p, start: s, end: `${String(e.getHours()).padStart(2, "0")}:${String(e.getMinutes()).padStart(2, "0")}` }));
  }, [f.shift_code, settings.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (isEdit || !f.asset_code) return;
    const prev = shifts.filter((x: any) => x.asset_code === f.asset_code && x.hm_end != null).sort((a: any, b: any) => (a.shift_end < b.shift_end ? 1 : -1))[0];
    setF(p => ({ ...p, hm_start: prev ? String(prev.hm_end) : "" }));   // no reading yet: clear the value of the unit picked before
  }, [f.asset_code]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = (r: any) => {
    setRec(r); setErrors([]);
    setF({ work_date: r.work_date, shift_code: r.shift_code, contractor_code: r.contractor_code, foreman_id: r.foreman_id, asset_code: r.asset_code, operator_id: r.operator_id ?? "", start: hhmm(r.shift_start), end: hhmm(r.shift_end), hm_start: r.hm_start == null ? "" : String(r.hm_start), hm_end: r.hm_end == null ? "" : String(r.hm_end), remark: r.remark ?? "", edit_reason: "" });
  };
  useEffect(() => { const p = takeEditing("ev_unit_shift"); if (p) load(p); }, []);
  const reset = (keep = true) => { setRec(null); setErrors([]); setF(p => ({ work_date: keep ? p.work_date : today(), shift_code: keep ? p.shift_code : "", contractor_code: keep ? p.contractor_code : "", foreman_id: keep ? p.foreman_id : "", asset_code: "", operator_id: "", start: keep ? p.start : "", end: keep ? p.end : "", hm_start: "", hm_end: "", remark: "", edit_reason: "" })); };

  function build(status: string): any {
    const startIso = f.work_date && f.start ? toIso(f.work_date, f.start) : "";
    let endIso = f.work_date && f.end ? toIso(f.work_date, f.end) : "";
    if (startIso && endIso && endIso <= startIso) endIso = new Date(new Date(endIso).getTime() + 864e5).toISOString();   // shift past midnight
    return {
      ...(rec ?? { id: crypto.randomUUID(), client_id: crypto.randomUUID(), is_deleted: false, created_at: new Date().toISOString() }),
      work_date: f.work_date, shift_code: f.shift_code, contractor_code: f.contractor_code, foreman_id: f.foreman_id, asset_code: f.asset_code, operator_id: f.operator_id || null,
      shift_start: startIso, shift_end: endIso, hm_start: num(f.hm_start), hm_end: num(f.hm_end), remark: txt(f.remark), status, edit_reason: txt(f.edit_reason), device_time: new Date().toISOString(),
    };
  }
  function validate(r: any, submit: boolean) {
    const e: string[] = [];
    if (!r.work_date) e.push(L("Date is required.", "Tanggal wajib diisi."));
    if (r.work_date > today()) e.push(L("A future date is not allowed.", "Tanggal masa depan tidak boleh."));
    if (!r.shift_code) e.push(L("Pick a shift.", "Pilih shift."));
    if (!r.contractor_code) e.push(L("Pick a contractor.", "Pilih kontraktor."));
    if (!r.foreman_id) e.push(L("Pick a foreman.", "Pilih foreman."));
    if (!r.asset_code) e.push(L("Pick a unit.", "Pilih unit."));
    if (!r.shift_start || !r.shift_end) e.push(L("Shift start and end are required.", "Jam mulai dan selesai shift wajib diisi."));
    else if ((new Date(r.shift_end).getTime() - new Date(r.shift_start).getTime()) / 36e5 > 24) e.push(L("A shift cannot be longer than 24 hours.", "Shift tidak boleh lebih dari 24 jam."));
    if (r.hm_start != null && r.hm_end != null && r.hm_end < r.hm_start) e.push(L("Hour meter end cannot be below the start.", "Hour meter akhir tidak boleh di bawah awal."));
    if (r.hm_start != null && r.hm_end != null && r.hm_end - r.hm_start > 24) e.push(L("Hour meter run cannot be more than 24 hours. Check the start and end readings.", "Jalan hour meter tidak boleh lebih dari 24 jam. Cek angka awal dan akhir."));
    if (r.hm_end != null && r.hm_start == null) e.push(L("Enter the hour meter start too.", "Isi juga hour meter awal."));
    if (submit && asset?.has_hour_meter !== false && (r.hm_start == null || r.hm_end == null)) e.push(L("Hour meter start and end are required before you submit.", "Hour meter awal dan akhir wajib diisi sebelum kirim."));
    if (shifts.some((x: any) => x.id !== r.id && x.work_date === r.work_date && x.shift_code === r.shift_code && x.asset_code === r.asset_code)) e.push(L("This unit already has a record for this date and shift.", "Unit ini sudah punya catatan untuk tanggal dan shift ini."));
    if (rec && rec.status !== "draft" && rec.status !== "returned" && !r.edit_reason) e.push(L("A change after submit needs a reason.", "Perubahan setelah kirim perlu alasan."));
    return e;
  }
  async function save(status: "draft" | "submitted") {
    const r = build(status === "submitted" ? "submitted" : rec && ["submitted", "checked", "approved"].includes(rec.status) ? rec.status : "draft");
    const e = validate(r, status === "submitted");
    setErrors(e); if (e.length) return;
    const { D } = await prod();
    await D.saveRecord("ev_unit_shift", r);
    last.date = r.work_date; last.shift = r.shift_code; last.contractor = r.contractor_code; last.foreman = r.foreman_id;
    dataChanged();
    if (runWarn) toast(L(`Saved, but check this: ${runWarn}`, `Tersimpan, tetapi periksa ini: ${runWarn}`), "warn");
    else toast(status === "submitted" ? L("Submitted. Saved on this device", "Terkirim. Tersimpan di perangkat") : L("Draft saved on this device", "Draft tersimpan di perangkat"));
    if (!isEdit) { setEditing("time_shift", r); reset(); go("time"); } else reset();
  }
  async function remove() {
    if (!rec || !await ask(L("Delete this unit shift and its time log?", "Hapus shift unit ini beserta log waktunya?"), { title: L("Delete data?", "Hapus data?"), ok: L("Delete", "Hapus"), danger: true })) return;
    const { D } = await prod();
    await D.saveBatch([{ tbl: "ev_unit_shift", rec: { ...rec, is_deleted: true } }, ...segs.filter((s: any) => s.unit_shift_id === rec.id).map((s: any) => ({ tbl: "ev_activity", rec: { ...s, is_deleted: true } }))]);
    dataChanged(); toast(L("Deleted", "Dihapus")); reset();
  }

  const fname = (id: string) => foremen.find((x: any) => x.id === id)?.full_name ?? "";
  const live = useMemo(() => shifts.map((s: any) => {
    const h = C ? C.unitShiftHours(s, segs.filter((x: any) => x.unit_shift_id === s.id), []) : null;
    return { ...s, _h: h };
  }), [shifts, segs, C]);
  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "shift_code", label: "Shift", type: "enum", get: r => r.shift_code },
    { k: "asset_code", label: L("Unit", "Unit"), type: "text", get: r => r.asset_code },
    { k: "foreman", label: "Foreman", type: "text", get: r => fname(r.foreman_id) },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
    { k: "hm", label: "HM", type: "num", get: r => (r.hm_start != null && r.hm_end != null ? r.hm_end - r.hm_start : null), show: r => (r.hm_start != null && r.hm_end != null ? fmtH(r.hm_end - r.hm_start) : "–") },
  ];

  const canEditNow = editable(info, rec);
  const dis = isEdit && !canEditNow;
  return (
    <div className="enter flex flex-col gap-5">
      <form onSubmit={e => { e.preventDefault(); save("draft"); }} autoComplete="off" id="f-unit">
        <Card>
          <CardTitle>{isEdit ? L("Edit", "Ubah") : L("New", "Baru")} · {L("Unit shift", "Shift unit")}</CardTitle>
          {!assets.length && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("No units yet. A site admin adds them under Settings > Master data.", "Belum ada unit. Site admin menambahkannya di Pengaturan > Data master.")}</div>}
          <fieldset disabled={dis} className="flex min-w-0 flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={e => set("work_date", e.target.value)} /></Field>
              <Field label="Shift"><Select name="shift_code" required value={f.shift_code} onChange={e => set("shift_code", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{shiftList.map((s: any) => <option key={s.code} value={s.code}>{s.label}</option>)}</Select></Field>
              <Field label={L("Contractor", "Kontraktor")}><Select name="contractor_code" required value={f.contractor_code} onChange={e => setF(p => ({ ...p, contractor_code: e.target.value, foreman_id: "", asset_code: "" }))}><option value="">{L("Select", "Pilih")}</option>{contractors.map((c: any) => <option key={c.code} value={c.code}>{c.label}</option>)}</Select></Field>
              <Field label="Foreman"><Select name="foreman_id" required value={f.foreman_id} onChange={e => set("foreman_id", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{foremen.filter((x: any) => !f.contractor_code || x.contractor_code === f.contractor_code).map((x: any) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</Select></Field>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label={L("Unit", "Unit")} className="col-span-2 sm:col-span-1"><Select name="asset_code" required value={f.asset_code} onChange={e => set("asset_code", e.target.value)}><option value="">{L("Select", "Pilih")}</option>{assets.filter((a: any) => !f.contractor_code || !a.contractor_code || a.contractor_code === f.contractor_code).map((a: any) => <option key={a.asset_code} value={a.asset_code}>{a.asset_code}</option>)}</Select></Field>
              <Field label={L("Operator (optional)", "Operator (opsional)")} className="col-span-2 sm:col-span-1"><Select name="operator_id" value={f.operator_id} onChange={e => set("operator_id", e.target.value)}><option value="">–</option>{ops.filter((o: any) => !f.contractor_code || !o.contractor_code || o.contractor_code === f.contractor_code).map((o: any) => <option key={o.id} value={o.id}>{o.full_name}</option>)}</Select></Field>
              <Field label={L("Shift start", "Mulai shift")}><Input name="start" type="time" required value={f.start} onChange={e => set("start", e.target.value)} /></Field>
              <Field label={L("Shift end", "Selesai shift")} hint={f.start && f.end && f.end <= f.start ? L("Next day", "Hari berikutnya") : undefined}><Input name="end" type="time" required value={f.end} onChange={e => set("end", e.target.value)} /></Field>
            </div>
            <fieldset className="flex flex-col gap-3 rounded-lg border p-3"><legend className="px-1 text-sm font-semibold text-brand">{L("Hour meter", "Hour meter")}{asset?.has_hour_meter === false ? ` · ${L("this unit has none", "unit ini tanpa HM")}` : ""}</legend>
              <div className="grid grid-cols-3 gap-3">
                <Field label={L("Start", "Awal")}><Input name="hm_start" type="number" step="0.1" min="0" inputMode="decimal" value={f.hm_start} onChange={e => set("hm_start", e.target.value)} /></Field>
                <Field label={L("End", "Akhir")}><Input name="hm_end" type="number" step="0.1" min="0" inputMode="decimal" value={f.hm_end} onChange={e => set("hm_end", e.target.value)} /></Field>
                <Field label={L("Run (h)", "Jalan (jam)")}><Input name="hm_run" readOnly value={runH != null ? fmtH(runH) : ""} /></Field>
              </div>
              {runWarn && <div id="hm-warn" className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{runWarn}</div>}
            </fieldset>
            <Field label={L("Remarks", "Catatan")}><Textarea name="remark" rows={2} value={f.remark} onChange={e => set("remark", e.target.value)} /></Field>
            {isEdit && rec.status !== "draft" && rec.status !== "returned" && <Field label={L("Reason for the change *", "Alasan perubahan *")}><Input name="edit_reason" value={f.edit_reason} onChange={e => set("edit_reason", e.target.value)} /></Field>}
          </fieldset>
          {dis && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("This record is already submitted. Ask your supervisor to return it before you change it.", "Catatan ini sudah dikirim. Minta atasan mengembalikannya sebelum diubah.")}</div>}
          <Msgs errors={errors} warns={[]} />
          {!dis && (
            <div className="flex flex-wrap gap-3">
              <button type="submit" id="b-save" className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md border border-input bg-card px-6 text-base font-medium">{L("Save draft", "Simpan draft")}</button>
              <button type="button" id="b-submit" onClick={() => save("submitted")} className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{L("Submit", "Kirim")}</button>
              {isEdit && <button type="button" onClick={() => reset()} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{L("Cancel", "Batal")}</button>}
              {isEdit && <button type="button" onClick={remove} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md bg-destructive px-5 text-base font-medium text-destructive-foreground">{L("Delete", "Hapus")}</button>}
            </div>
          )}
          {isEdit && <button type="button" onClick={() => { setEditing("time_shift", rec); go("time"); }} className="self-start text-sm font-medium underline">{L("Open the time log of this shift", "Buka log waktu shift ini")}</button>}
        </Card>
      </form>
      <RecordList id="f:ev_unit_shift" title={L("Unit shift records", "Data shift unit")} rows={live} cols={cols} sort={{ k: "work_date", dir: -1 }}
        onOpen={r => { load(r); window.scrollTo({ top: 0, behavior: "smooth" }); }} canOpen={() => canPForm(info, "unit")} />
    </div>
  );
}

"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select } from "../ui/input";
import { Field, today } from "../form-kit";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { dataChanged, fmtH, fmtPct, prod, useRows, type PInfo } from "@/lib/prod-boot";
import { HSE_COUNTS, delayLabel } from "@/lib/prod/defs.js";
import { Tile, listOpts } from "./entry-kit";

// F10 Daily foreman report: one date and shift on one page, built from F01 to F09 (nothing is typed here), and the
// button that submits the drafts of that date and shift. Rows without a shift (fuel receipts and dips, surveys,
// assays, works progress) are taken by date. A unit shift without its hour meter readings is held back (K4).
const sticky = { date: "", shift: "" };
const FORM_OF: Record<string, string> = { ev_unit_shift: "F01", ev_trip: "F03", ev_fuel_issue: "F04", ev_fuel_receipt: "F04", ev_fuel_dip: "F04", ev_rain_gauge: "F05", ev_sample: "F06", ev_assay: "F06", ev_stock_survey: "F07", ev_hse_day: "F08", ev_hazard: "F08", ev_manpower: "F09", ev_work_progress: "F09" };
const TABLES = ["ev_unit_shift", "ev_activity", ...Object.keys(FORM_OF)];
const q = (v: number | null | undefined, m: string) => (v == null ? "–" : `${fmtH(v)} ${m === "overburden" ? "BCM" : "t"}`);

export function ReportForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const toast = useToast(), ask = useConfirm();
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const [date, setDate] = useState(sticky.date || today());
  const [pickedShift, setShift] = useState(sticky.shift);
  const pick = (d: string, s: string) => { sticky.date = d; sticky.shift = s; setDate(d); setShift(s); };
  const T = useTables();
  const { rows: codes } = useRows<any>("pd_activity_code");
  const { rows: assets } = useRows<any>("pd_asset");
  const { rows: locs } = useRows<any>("pd_location");
  const { rows: lists } = useRows<any>("pd_list_item", (a: any) => a.is_active);
  const shiftList = listOpts(lists, "shift");
  const shift = pickedShift || shiftList[0]?.code || "";

  const inDay = (r: any) => r.work_date === date && (r.shift_code === undefined || r.shift_code === shift);
  const pitOf = (code: string) => { let l = locs.find((x: any) => x.location_code === code), n = 0; while (l && l.kind !== "pit" && l.parent_code && n++ < 5) l = locs.find((x: any) => x.location_code === l.parent_code); return l?.kind === "pit" ? l.location_code : ""; };

  const R = useMemo(() => {
    if (!C || !T) return null;
    const us = T.ev_unit_shift.filter(inDay);
    const ids = new Set(us.map((s: any) => s.id));
    const segs = T.ev_activity.filter((s: any) => ids.has(s.unit_shift_id));
    const group = new Map(assets.map((a: any) => [a.asset_code, a.asset_group || "–"]));
    const hrs = us.map((s: any) => ({ g: group.get(s.asset_code) ?? "–", ...C.unitShiftHours(s, segs.filter((x: any) => x.unit_shift_id === s.id), codes) }));
    const avail = [...new Set(hrs.map(h => h.g))].sort().map(g => ({ g, ...C.groupAvailability(hrs.filter(h => h.g === g)) }));
    const cm = new Map(codes.map((c: any) => [c.code, c]));
    const delays = new Map<string, number>();
    for (const s of segs) { const c: any = cm.get(s.activity_code); if (c?.category === "D") delays.set(c.delay_code, (delays.get(c.delay_code) ?? 0) + (Date.parse(s.end_at) - Date.parse(s.start_at)) / 36e5); }
    const trips = T.ev_trip.filter(inDay).map((t: any) => ({ ...t, qty: t.qty ?? C.tripQty(t.trips, t.factor_used) }));
    const prodRows = C.productionDay(trips, pitOf);
    const fuelL = T.ev_fuel_issue.filter(inDay).reduce((a: number, r: any) => a + (r.litres ?? 0), 0);
    const mm = T.ev_rain_gauge.filter(inDay).reduce((a: number, r: any) => a + (r.rainfall_mm ?? 0), 0);
    const hse = T.ev_hse_day.find(inDay) ?? null;
    const hz = T.ev_hazard.filter(inDay);
    const mp = T.ev_manpower.filter(inDay).reduce((a: number, r: any) => a + (r.headcount ?? 0), 0);
    const works = T.ev_work_progress.filter((r: any) => r.work_date === date);
    const samples = T.ev_sample.filter(inDay).length;
    const { ready, held } = C.dayDrafts(T, date, shift, assets);
    const counts = new Map<string, { draft: number; sent: number }>();
    for (const t of Object.keys(FORM_OF)) for (const r of T[t].filter(inDay)) { const k = FORM_OF[t]; const x = counts.get(k) ?? { draft: 0, sent: 0 }; if (r.status === "draft") x.draft++; else x.sent++; counts.set(k, x); }
    return { us, avail, delays: [...delays.entries()].sort((a, b) => b[1] - a[1]), prodRows, fuelL, mm, hse, hz, mp, works, samples, ready, held, counts: [...counts.entries()].sort() };
  }, [C, T, codes, assets, locs, date, shift]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submitAll() {
    if (!R?.ready.length) return;
    if (!await ask(L(`Submit ${R.ready.length} draft entries of ${date} ${shift}? After this only your supervisor can return them for a change.`, `Kirim ${R.ready.length} data draft ${date} ${shift}? Setelah ini hanya atasan yang bisa mengembalikannya untuk diubah.`), { title: L("Submit the day?", "Kirim hari ini?"), ok: L("Submit", "Kirim") })) return;
    const { D } = await prod();
    await D.saveBatch(R.ready.map(({ tbl, rec }: any) => ({ tbl, rec: { ...rec, status: "submitted" } })));
    dataChanged();
    toast(L(`${R.ready.length} entries submitted`, `${R.ready.length} data terkirim`));
  }

  const hseAlert = R?.hse ? (HSE_COUNTS as any[]).filter(c => c.alert && R.hse[c.k] > 0) : [];
  return (
    <div className="enter flex flex-col gap-5">
      <Card>
        <CardTitle>{L("Date and shift", "Tanggal dan shift")}</CardTitle>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label={L("Date", "Tanggal")}><Input name="work_date" type="date" max={today()} value={date} onChange={e => pick(e.target.value, shift)} /></Field>
          <Field label="Shift"><Select name="shift_code" value={shift} onChange={e => pick(date, e.target.value)}>{shiftList.map((s: any) => <option key={s.code} value={s.code}>{s.label || s.code}</option>)}</Select></Field>
        </div>
      </Card>
      {!R ? null : <>
        <Card>
          <CardTitle>{L("Entries and submit", "Data dan kirim")}</CardTitle>
          <div className="overflow-x-auto"><table id="rep-entries" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">{L("Form", "Form")}</th><th className="pr-3 text-right">{L("Draft", "Draft")}</th><th className="text-right">{L("Submitted or later", "Terkirim atau lanjut")}</th></tr></thead>
            <tbody>{R.counts.map(([k, x]) => <tr key={k} className="border-t"><td className="py-1 pr-3">{k}</td><td className="pr-3 text-right tabular-nums">{x.draft}</td><td className="text-right tabular-nums">{x.sent}</td></tr>)}</tbody>
          </table></div>
          {!R.counts.length && <p className="text-sm text-muted-foreground">{L("Nothing entered for this date and shift.", "Belum ada data untuk tanggal dan shift ini.")}</p>}
          {R.held.length > 0 && (
            <div id="rep-held" className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">
              {L("Held back until fixed: ", "Ditahan sampai diperbaiki: ")}{R.held.map((h: any) => `${h.rec.asset_code} (${L("hour meter start and end are needed", "hour meter awal dan akhir wajib")})`).join(", ")}
              {" "}<button type="button" className="font-medium underline" onClick={() => go("unit")}>{L("Open Unit shift", "Buka Shift unit")}</button>
            </div>
          )}
          {info.can_write && <button type="button" id="b-submit-day" disabled={!R.ready.length} onClick={submitAll}
            className="inline-flex h-[var(--control-h-lg)] items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm disabled:opacity-50">
            {R.ready.length ? L(`Submit ${R.ready.length} drafts`, `Kirim ${R.ready.length} draft`) : L("No drafts to submit", "Tidak ada draft untuk dikirim")}</button>}
        </Card>

        <Card>
          <CardTitle>{L("Production (F03)", "Produksi (F03)")}</CardTitle>
          {R.prodRows.length ? <div className="overflow-x-auto"><table id="rep-prod" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">{L("Contractor", "Kontraktor")}</th><th className="pr-3">Pit</th><th className="pr-3">Material</th><th className="pr-3">{L("Class", "Kelas")}</th><th className="pr-3 text-right">{L("Trips", "Rit")}</th><th className="text-right">{L("Quantity", "Jumlah")}</th></tr></thead>
            <tbody>{R.prodRows.map((r: any, i: number) => <tr key={i} className="border-t"><td className="py-1 pr-3">{r.contractor_code}</td><td className="pr-3">{r.pit_code || "–"}</td><td className="pr-3">{r.material_code}</td><td className="pr-3">{r.grade_class || "–"}</td><td className="pr-3 text-right tabular-nums">{r.trips}</td><td className="text-right font-medium tabular-nums">{q(r.qty, r.material_code)}</td></tr>)}</tbody>
          </table></div> : <p className="text-sm text-muted-foreground">{L("No trips.", "Tidak ada rit.")}</p>}
        </Card>

        <Card>
          <CardTitle>{L("Units and delays (F01, F02)", "Unit dan delay (F01, F02)")}</CardTitle>
          {R.avail.length ? <div className="overflow-x-auto"><table id="rep-avail" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">{L("Group", "Grup")}</th><th className="pr-3 text-right">{L("Units", "Unit")}</th><th className="pr-3 text-right">PA</th><th className="pr-3 text-right">MA</th><th className="pr-3 text-right">UA</th><th className="text-right">EU</th></tr></thead>
            <tbody>{R.avail.map((a: any) => <tr key={a.g} className="border-t"><td className="py-1 pr-3">{a.g}</td><td className="pr-3 text-right tabular-nums">{a.n}</td><td className="pr-3 text-right tabular-nums">{fmtPct(a.pa)}</td><td className="pr-3 text-right tabular-nums">{fmtPct(a.ma)}</td><td className="pr-3 text-right tabular-nums">{fmtPct(a.ua)}</td><td className="text-right tabular-nums">{fmtPct(a.eu)}</td></tr>)}</tbody>
          </table></div> : <p className="text-sm text-muted-foreground">{L("No unit shifts.", "Tidak ada shift unit.")}</p>}
          {R.delays.length > 0 && <p id="rep-delays" className="text-sm">{L("Delays: ", "Delay: ")}{R.delays.map(([k, h]) => `${delayLabel(k)} ${fmtH(h)} h`).join(" · ")}</p>}
        </Card>

        <div id="rep-tiles" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Tile label={L("Fuel issued (F04)", "BBM keluar (F04)")} value={`${Math.round(R.fuelL).toLocaleString("en-US")} L`} />
          <Tile label={L("Rain gauge (F05)", "Curah hujan (F05)")} value={`${fmtH(R.mm)} mm`} />
          <Tile label={L("Samples taken (F06)", "Sampel diambil (F06)")} value={String(R.samples)} />
          <Tile label={L("Hazards reported (F08)", "Hazard dilaporkan (F08)")} value={String(R.hz.length)} />
          <Tile label={L("Headcount (F09)", "Jumlah orang (F09)")} value={String(R.mp)} />
          <Tile label={L("Works items (F09)", "Item pekerjaan (F09)")} value={String(R.works.length)} />
          <Tile label={L("HSE counts (F08)", "Hitungan HSE (F08)")} value={R.hse ? L("entered", "sudah diisi") : L("missing", "belum diisi")} tone={R.hse ? undefined : "warn"} />
          <Tile label={L("Unit shifts (F01)", "Shift unit (F01)")} value={String(R.us.length)} />
        </div>
        {hseAlert.length > 0 && <div id="rep-hse-alert" role="alert" className="rounded-md border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-sm text-danger">{L(`${hseAlert.map(c => c.en).join(", ")} reported. The HSE officer and KTT must know now.`, `${hseAlert.map(c => c.id).join(", ")} dilaporkan. HSE officer dan KTT harus tahu sekarang.`)}</div>}
      </>}
    </div>
  );
}

/** Every entry table of the report, reloaded when anything is saved (deleted rows left out). */
function useTables() {
  const [T, setT] = useState<Record<string, any[]> | null>(null);
  useEffect(() => {
    const load = async () => {
      const { D } = await prod();
      if (!D.db) return;
      const o: Record<string, any[]> = {};
      for (const t of TABLES) o[t] = (await D.db[t].toArray()).filter((r: any) => !r.is_deleted);
      setT(o);
    };
    load(); window.addEventListener("prod-data", load);
    return () => window.removeEventListener("prod-data", load);
  }, []);
  return T;
}

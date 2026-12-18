"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
// Production Data group: Import Data, Data Records, Download RAW Data (same place as in Exploration Data Entry).
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { Card, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { RecordList, type Col } from "../record-list";
import { useToast } from "../toast";
import { today } from "../form-kit";
import { loadXlsxLib } from "../import-view";
import { dataChanged, hhmm, prod, type PInfo } from "@/lib/prod-boot";
import { statusLabel } from "./unit-form";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
function saveFile(data: BlobPart, name: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type: XLSX_MIME })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
const stamp = () => new Date().toLocaleString("sv-SE").replace(/[-:]/g, "").replace(" ", "-").slice(0, 13);

// entry tables: form code, the tab that holds it, and a one-line detail for the records list
const ENTRY: Record<string, { form: string; tab: string; detail: (r: any, x: any) => string }> = {
  ev_unit_shift: { form: "F01", tab: "unit", detail: r => `${r.asset_code} · HM ${r.hm_start ?? "–"}–${r.hm_end ?? "–"}` },
  ev_activity: { form: "F02", tab: "time", detail: (r, x) => `${x.shift(r)?.asset_code ?? ""} · ${r.activity_code} ${hhmm(r.start_at)}–${hhmm(r.end_at)}` },
  ev_trip: { form: "F03", tab: "trips", detail: r => `${r.trips} × ${r.material_code} · ${r.source_location} → ${r.dest_location}` },
  ev_fuel_issue: { form: "F04", tab: "fuel", detail: r => `${r.asset_code} · ${r.litres} L · ${r.tank_code}` },
  ev_fuel_receipt: { form: "F04", tab: "fuel", detail: r => `${r.tank_code} + ${r.litres} L` },
  ev_fuel_dip: { form: "F04", tab: "fuel", detail: r => `${r.tank_code} dip ${r.litres} L` },
  ev_rain_gauge: { form: "F05", tab: "weather", detail: r => `${r.location_code} · ${r.rainfall_mm} mm` },
  ev_sample: { form: "F06", tab: "samples", detail: r => `${r.sample_no} · ${r.location_code} · ${r.increments} incr.` },
  ev_assay: { form: "F06", tab: "samples", detail: (r, x) => `${x.sampleNo(r.sample_id)} · Ni ${r.ni_pct ?? "–"} · Fe ${r.fe_pct ?? "–"}` },
  ev_stock_survey: { form: "F07", tab: "stock", detail: r => `${r.stockpile_code} ${r.grade_class} · ${r.survey_t} t` },
  ev_hse_day: { form: "F08", tab: "hse", detail: r => `NM ${r.near_miss} · FAI ${r.first_aid} · LTI ${r.lost_time}` },
  ev_hazard: { form: "F08", tab: "hse", detail: r => `${r.location_code} · ${r.risk_level} · ${r.description}` },
  ev_manpower: { form: "F09", tab: "manpower", detail: r => `${r.contractor_code} · ${r.role_code} ${r.headcount}` },
  ev_work_progress: { form: "F09", tab: "manpower", detail: r => `${r.location_code} · ${r.work_item} ${r.progress_pct}%` },
};

/** Every row of every entry table on this device, with its sync state from the outbox. Reloads after any save or sync. */
function useAll() {
  const [d, setD] = useState<{ T: Record<string, any[]>; pend: Map<string, any> } | null>(null);
  useEffect(() => {
    const load = async () => {
      const { D } = await prod();
      if (!D.db) return;
      const T: Record<string, any[]> = {};
      for (const t of [...D.EVENTS, ...D.MASTER]) T[t] = await D.db[t].toArray();
      setD({ T, pend: new Map((await D.db.outbox.toArray()).map((o: any) => [o.key, o])) });
    };
    load(); window.addEventListener("prod-data", load);
    return () => window.removeEventListener("prod-data", load);
  }, []);
  return d;
}
const syncOf = (pend: Map<string, any>, key: string) => { const o = pend.get(key); return o ? (o.err ? "error" : "pending") : "synced"; };
const SYNC_LAB = (v: string) => ({ synced: L("Sent", "Terkirim"), pending: L("Waiting", "Menunggu"), error: L("Refused", "Ditolak") }[v] ?? v);

export function ProdRecords({ go }: { go: (tab: string) => void }) {
  const d = useAll();
  const rows = useMemo(() => {
    if (!d) return [];
    const shifts = new Map(d.T.ev_unit_shift.map((s: any) => [s.id, s]));
    const samples = new Map(d.T.ev_sample.map((s: any) => [s.id, s.sample_no]));
    const x = { shift: (r: any) => shifts.get(r.unit_shift_id), sampleNo: (id: string) => samples.get(id) ?? "?" };
    return Object.entries(ENTRY).flatMap(([tbl, e]) => d.T[tbl].filter((r: any) => !r.is_deleted).map((r: any) => {
      const sh = tbl === "ev_activity" ? x.shift(r) : null;
      return { _tbl: tbl, id: r.id, form: e.form, date: r.work_date ?? sh?.work_date ?? "", shift: r.shift_code ?? sh?.shift_code ?? "", detail: e.detail(r, x), status: r.status ?? sh?.status ?? "", sync: syncOf(d.pend, `${tbl}:${r.id}`) };
    }));
  }, [d]);
  if (!d) return <div className="text-sm text-muted-foreground" aria-busy>{L("Loading…", "Memuat…")}</div>;
  const cols: Col[] = [
    { k: "form", label: "Form", type: "enum", get: r => r.form },
    { k: "date", label: L("Date", "Tanggal"), type: "date", get: r => r.date },
    { k: "shift", label: "Shift", type: "enum", get: r => r.shift },
    { k: "detail", label: "Detail", type: "text", get: r => r.detail },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
    { k: "sync", label: L("Server", "Server"), type: "enum", get: r => r.sync, lab: SYNC_LAB },
  ];
  const counts = Object.entries(ENTRY).map(([t, e]) => [e.form, d.T[t].filter((r: any) => !r.is_deleted).length] as const)
    .reduce((m, [f, n]) => m.set(f, (m.get(f) ?? 0) + n), new Map<string, number>());
  return (
    <div className="enter flex flex-col gap-5">
      <Card id="pr-head">
        <CardTitle>{L("Data Records", "Data Records")}</CardTitle>
        <p className="text-sm text-muted-foreground">{L("Everything on this device, from every form, with what the server has: Sent, Waiting or Refused. Entries of the last 14 days come down from the server after sync. Filter by column, search, or tap a column title to sort; tap a row to open its form.", "Semua data di perangkat ini dari semua form, dengan status server: Terkirim, Menunggu atau Ditolak. Data 14 hari terakhir turun dari server setelah sinkron. Filter per kolom, cari, atau ketuk judul kolom untuk mengurutkan; ketuk baris untuk membuka form-nya.")}</p>
        <p className="text-sm" id="pr-counts">{[...counts.entries()].map(([f, n]) => `${f} ${n}`).join(" · ")}</p>
      </Card>
      <RecordList id="p:all" title={L("All entries", "Semua data")} rows={rows} cols={cols} sort={{ k: "date", dir: -1 }} onOpen={r => go(ENTRY[r._tbl].tab)} canOpen={() => true} />
    </div>
  );
}

export function ProdRawDownload({ info }: { info: PInfo }) {
  const toast = useToast();
  const d = useAll();
  async function download(onlyPending: boolean, withSettings: boolean) {
    if (!d) return;
    const { buildXlsx }: any = await import("@/lib/core/xlsx-lite.js");
    const S: any = await import("@/lib/prod/sync.js");
    const tables = [...Object.keys(ENTRY), ...(withSettings ? S.MASTER_ORDER : [])];
    const { D } = await prod();
    const sheets = tables.map((t: string) => {
      const cols: string[] = S.COLS[t];
      const rows = d.T[t].filter((r: any) => !onlyPending || d.pend.has(`${t}:${D.pkOf(t, r)}`));
      return { name: t, header: [...cols, "server", "error"], rows: rows.map((r: any) => { const k = `${t}:${D.pkOf(t, r)}`; return [...cols.map(c => r[c] ?? null), syncOf(d.pend, k), d.pend.get(k)?.err ?? ""]; }) };
    }).filter((s: any) => s.rows.length);
    if (!sheets.length) return toast(onlyPending ? L("Nothing is waiting to be sent.", "Tidak ada data yang menunggu dikirim.") : L("No data on this device yet.", "Belum ada data di perangkat ini."), "err");
    const meta = { name: "Info", header: ["item", "value"], rows: [["Site", info.site], ["User", `${info.name} <${info.email ?? ""}>`], ["Exported", new Date().toISOString()], ["Content", onlyPending ? "Rows not sent yet" : "All rows on this device"]] };
    saveFile(buildXlsx([...sheets, meta]), `production_${info.site}_${onlyPending ? "unsent" : "raw"}_${stamp()}.xlsx`);
    toast(L("Excel file downloaded", "File Excel diunduh"));
  }
  const pending = d ? d.pend.size : 0;
  return (
    <div className="enter flex flex-col gap-5">
      <Card id="raw">
        <CardTitle>{L("Download RAW Data", "Unduh data RAW")}</CardTitle>
        <p className="text-sm text-muted-foreground">{L("One sheet per table with the server column names, plus whether each row is sent. Use it as a backup when the device has been offline for long, or to check data in Excel. Calculated figures (PA, production, book) are not in it.", "Satu sheet per tabel dengan nama kolom server, plus status kirim tiap baris. Pakai sebagai cadangan bila perangkat lama offline, atau untuk cek data di Excel. Angka hitungan (PA, produksi, buku) tidak termasuk.")}</p>
        <div className="flex flex-wrap gap-3">
          <Button id="raw-pend" disabled={!pending} onClick={() => download(true, true)}><Download />{L(`Not sent yet (${pending})`, `Belum terkirim (${pending})`)}</Button>
          <Button id="raw-all" variant="outline" onClick={() => download(false, false)}><Download />{L("All entries", "Semua data")}</Button>
          <Button id="raw-set" variant="outline" onClick={() => download(false, true)}><Download />{L("Entries and settings", "Data dan pengaturan")}</Button>
        </div>
      </Card>
    </div>
  );
}

export function ProdImport({ info }: { info: PInfo }) {
  const toast = useToast();
  const [res, setRes] = useState<any[] | null>(null);
  const [file, setFile] = useState("");
  const [busy, setBusy] = useState(false);
  async function template() {
    const { buildXlsx }: any = await import("@/lib/core/xlsx-lite.js");
    const I: any = await import("@/lib/prod/importer.js");
    saveFile(buildXlsx(I.templateSheets()), `production_import_template_${info.site}.xlsx`);
  }
  async function pick(f?: File) {
    if (!f) return;
    setBusy(true); setRes(null); setFile(f.name);
    try {
      const X = await loadXlsxLib();
      const I: any = await import("@/lib/prod/importer.js");
      const { D } = await prod();
      const wb = X.read(await f.arrayBuffer(), { cellDates: true });
      const book: Record<string, any[]> = {};
      for (const n of wb.SheetNames) book[n] = X.utils.sheet_to_json(wb.Sheets[n], { defval: null, raw: true });
      setRes(I.parseBook(book, { today: today(), isAdmin: info.can_admin, samples: await D.db.ev_sample.toArray(), now: new Date().toISOString() }));
    } catch (e: any) { toast(String(e?.message || e), "err"); }
    setBusy(false);
  }
  async function run() {
    if (!res) return;
    const items = res.flatMap(r => r.ok.map((rec: any) => ({ tbl: r.tbl, rec })));
    const { D } = await prod();
    await D.saveBatch(items);
    dataChanged(); setRes(null);
    toast(L(`${items.length} rows imported. They are sent at the next sync; the server checks each one.`, `${items.length} baris diimpor. Dikirim saat sinkron berikutnya; server mengecek tiap baris.`));
  }
  const nOk = res?.reduce((a, r) => a + r.ok.length, 0) ?? 0, nBad = res?.reduce((a, r) => a + r.bad.length, 0) ?? 0;
  return (
    <div className="enter flex flex-col gap-5">
      <Card id="imp">
        <CardTitle>{L("Import Data", "Impor data")}</CardTitle>
        <p className="text-sm text-muted-foreground">{L("Fill the template (one sheet per table) and pick the file. Rows are checked here first; good rows are saved as drafts and sent like a form entry. Unit shifts, time logs, trips and fuel issues are linked to each other, so enter those in their forms. Settings sheets need a site admin.", "Isi template (satu sheet per tabel) lalu pilih file. Baris dicek di sini dulu; baris yang benar disimpan sebagai draft dan dikirim seperti input form. Shift unit, log waktu, rit dan pengisian BBM saling terhubung, jadi isi lewat form-nya. Sheet pengaturan perlu site admin.")}</p>
        <div className="flex flex-wrap gap-3">
          <Button id="imp-tpl" variant="outline" onClick={template}><Download />{L("Download template", "Unduh template")}</Button>
          <label className="inline-flex h-[var(--control-h)] cursor-pointer items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
            <FileSpreadsheet className="size-4" />{busy ? L("Reading…", "Membaca…") : L("Pick .xlsx file", "Pilih file .xlsx")}
            <input id="imp-file" type="file" accept=".xlsx,.xls" className="sr-only" disabled={busy} onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        </div>
      </Card>
      {res && (
        <Card id="imp-res">
          <CardTitle>{file}</CardTitle>
          {!res.length && <p className="text-sm text-warning">{L("No sheet of the template was found in this file.", "Tidak ada sheet template di file ini.")}</p>}
          {res.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">Sheet</th><th className="pr-3 text-right">{L("Good", "Benar")}</th><th className="text-right">{L("Refused", "Ditolak")}</th></tr></thead>
            <tbody>{res.map(r => <tr key={r.name} className="border-t"><td className="py-1 pr-3">{r.name}</td><td className="pr-3 text-right tabular-nums">{r.ok.length}</td><td className={`text-right tabular-nums ${r.bad.length ? "font-medium text-danger" : ""}`}>{r.bad.length}</td></tr>)}</tbody>
          </table></div>}
          {nBad > 0 && <ul id="imp-bad" className="list-disc pl-5 text-sm text-danger">{res.flatMap(r => r.bad.map((b: any) => <li key={`${r.name}${b.row}`}>{r.name}{b.row ? `, row ${b.row}` : ""}: {b.why}</li>)).slice(0, 30)}</ul>}
          <Button id="imp-run" disabled={!nOk || !info.can_write} onClick={run}>{L(`Import ${nOk} good rows`, `Impor ${nOk} baris benar`)}</Button>
        </Card>
      )}
    </div>
  );
}

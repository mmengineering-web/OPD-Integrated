"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select } from "../ui/input";
import { Field, today } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { az, fmtH, prod, useRows, canPForm, type PInfo } from "@/lib/prod-boot";
import { GRADE_CLASSES } from "@/lib/prod/defs.js";
import { statusLabel } from "./unit-form";
import { EntryCard, Tile, useEntry } from "./entry-kit";

// F07 Stockpile survey: the only stockpile figure typed by hand. The book (opening + trips in - trips out, from F03) is
// calculated; each survey is compared with the book of its date (K8). Waiting survey (WS) = tonnes moved in since the last survey.
type F = { work_date: string; stockpile_code: string; grade_class: string; survey_t: string; edit_reason: string };
const sticky = { date: "", sp: "" };
const t_ = (v: number | null | undefined) => (v == null ? "–" : `${fmtH(v)} t`);

export function StockForm({ info, go }: { info: PInfo; go: (tab: string) => void }) {
  const { rows: surveys } = useRows<any>("ev_stock_survey");
  const { rows: trips } = useRows<any>("ev_trip");
  const { rows: openings } = useRows<any>("pd_stockpile_open");
  const { rows: locs0 } = useRows<any>("pd_location");
  const { rows: settings } = useRows<any>("pd_setting");
  const [C, setC] = useState<any>(null);
  useEffect(() => { prod().then(p => setC(p.C)); }, []);
  const sps = useMemo(() => az(locs0.filter((l: any) => l.kind === "stockpile" && l.is_active !== false), (l: any) => l.location_code), [locs0]);
  const tolPct = Number(settings.find((s: any) => s.key === "survey_tolerance_pct")?.value ?? 5);
  const book = useMemo(() => { const sp = new Set(locs0.filter((l: any) => l.kind === "stockpile").map((l: any) => l.location_code)); return C ? C.stockBook(openings, trips, (c: string) => sp.has(c)) : []; }, [C, openings, trips, locs0]);
  const state = useMemo(() => (C ? C.surveyState(book, surveys, openings, tolPct / 100) : []), [C, book, surveys, openings, tolPct]);
  const cmp = (r: any) => (C ? C.checkSurvey(r, book, tolPct / 100, openings.find((o: any) => o.stockpile_code === r.stockpile_code && o.grade_class === r.grade_class)) : null);

  const e = useEntry<F>({
    tbl: "ev_stock_survey",
    blank: () => ({ work_date: sticky.date || today(), stockpile_code: sticky.sp, grade_class: "", survey_t: "", edit_reason: "" }),
    toRow: (f, base) => ({ ...base, work_date: f.work_date, stockpile_code: f.stockpile_code, grade_class: f.grade_class, survey_t: f.survey_t.trim() === "" ? null : Number(f.survey_t) }),
    fromRow: r => ({ work_date: r.work_date, stockpile_code: r.stockpile_code, grade_class: r.grade_class, survey_t: String(r.survey_t), edit_reason: "" }),
    check: (r, _f, rec) => {
      const er: string[] = [], w: string[] = [];
      if (!r.stockpile_code) er.push(L("Pick the stockpile.", "Pilih stockpile."));
      if (!r.grade_class) er.push(L("Pick the grade class.", "Pilih kelas kadar."));
      if (r.survey_t == null || !(r.survey_t >= 0)) er.push(L("Surveyed tonnes must be 0 or more.", "Ton survey harus 0 atau lebih."));
      if (surveys.some((s: any) => s.id !== rec?.id && s.work_date === r.work_date && s.stockpile_code === r.stockpile_code && s.grade_class === r.grade_class)) er.push(L("This stockpile and class already has a survey on this date. Open it to change it.", "Stockpile dan kelas ini sudah punya survey di tanggal ini. Buka untuk mengubahnya."));
      if (er.length) return { e: er, w };
      const c = cmp(r);
      if (c?.flag === "WARN") w.push(L(`Survey differs from the book (${t_(c.book_closing_t)}) by ${c.diff_pct}%, more than ${tolPct}%. Check for missing trips (F03) or a wrong class.`, `Survey beda ${c.diff_pct}% dari buku (${t_(c.book_closing_t)}), lebih dari ${tolPct}%. Cek rit yang belum dicatat (F03) atau kelas yang salah.`));
      if (c?.flag === "NO BOOK") w.push(L("No book balance for this stockpile and class yet: set its opening balance in Settings.", "Belum ada saldo buku untuk stockpile dan kelas ini: isi saldo awal di Pengaturan."));
      return { e: er, w };
    },
    done: r => `${r.stockpile_code} ${r.grade_class} ${t_(r.survey_t)}`,
    after: r => Object.assign(sticky, { date: r.work_date, sp: r.stockpile_code }),
  });
  const { f, set } = e;
  const live = f.stockpile_code && f.grade_class && f.survey_t.trim() !== "" ? cmp({ work_date: f.work_date, stockpile_code: f.stockpile_code, grade_class: f.grade_class, survey_t: Number(f.survey_t) }) : null;

  const cols: Col[] = [
    { k: "work_date", label: L("Date", "Tanggal"), type: "date", get: r => r.work_date },
    { k: "sp", label: "Stockpile", type: "text", get: r => r.stockpile_code },
    { k: "cls", label: L("Class", "Kelas"), type: "enum", get: r => r.grade_class },
    { k: "t", label: L("Survey (t)", "Survey (t)"), type: "num", get: r => r.survey_t },
    { k: "status", label: "Status", type: "enum", get: r => r.status, lab: statusLabel },
  ];

  return (
    <div className="enter flex flex-col gap-5">
      <EntryCard id="f-stock" title={L("Stockpile survey", "Survey stockpile")} addLabel={L("Add survey", "Tambah survey")} info={info} e={e}>
        {!sps.length && <div className="text-sm text-muted-foreground">{L("No stockpile is set up yet. Add a location of kind stockpile.", "Belum ada stockpile. Tambahkan lokasi jenis stockpile.")} <button type="button" className="font-medium underline" onClick={() => go("settings")}>{L("Open Settings", "Buka Pengaturan")}</button></div>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label={L("Survey date", "Tanggal survey")}><Input name="work_date" type="date" required max={today()} value={f.work_date} onChange={ev => set("work_date", ev.target.value)} /></Field>
          <Field label="Stockpile"><Select name="stockpile_code" required value={f.stockpile_code} onChange={ev => set("stockpile_code", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{sps.map((l: any) => <option key={l.location_code} value={l.location_code}>{l.location_code}{l.name && l.name !== l.location_code ? ` · ${l.name}` : ""}</option>)}</Select></Field>
          <Field label={L("Grade class", "Kelas kadar")}><Select name="grade_class" required value={f.grade_class} onChange={ev => set("grade_class", ev.target.value)}><option value="">{L("Select", "Pilih")}</option>{GRADE_CLASSES.map((g: string) => <option key={g} value={g}>{g}</option>)}</Select></Field>
          <Field label={L("Surveyed (wet t)", "Hasil survey (t basah)")}><Input name="survey_t" type="number" min="0" step="0.01" inputMode="decimal" required value={f.survey_t} onChange={ev => set("survey_t", ev.target.value)} /></Field>
        </div>
        <div id="stock-live" className="grid grid-cols-3 gap-2" aria-live="polite">
          <Tile label={L("Book on this date", "Buku di tanggal ini")} value={live ? t_(live.book_closing_t) : "–"} />
          <Tile label={L("Difference", "Selisih")} value={live?.diff_pct != null ? `${live.diff_pct > 0 ? "+" : ""}${live.diff_pct}%` : "–"} tone={live?.flag === "WARN" ? "warn" : undefined} />
          <Tile label={L("Tolerance", "Toleransi")} value={`${tolPct}%`} />
        </div>
      </EntryCard>

      {state.length > 0 && (
        <Card>
          <CardTitle>{L("Stockpile book and survey", "Buku dan survey stockpile")}</CardTitle>
          <p className="text-sm text-muted-foreground">{L("Book = opening balance + trips in - trips out (F03). Waiting survey = tonnes moved in since the last survey.", "Buku = saldo awal + rit masuk - rit keluar (F03). Menunggu survey = ton masuk sejak survey terakhir.")}</p>
          <div className="overflow-x-auto"><table id="stock-state" className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-3">Stockpile</th><th className="pr-3">{L("Class", "Kelas")}</th><th className="pr-3 text-right">{L("Book now", "Buku kini")}</th><th className="pr-3 text-right">{L("Last survey", "Survey terakhir")}</th><th className="pr-3 text-right">{L("Diff", "Selisih")}</th><th className="text-right">{L("Waiting survey", "Menunggu survey")}</th></tr></thead>
            <tbody>{state.map((s: any) => <tr key={`${s.stockpile_code}|${s.grade_class}`} className="border-t">
              <td className="py-1 pr-3">{s.stockpile_code}</td><td className="pr-3">{s.grade_class}</td>
              <td className="pr-3 text-right tabular-nums">{t_(s.book_t)}</td>
              <td className="pr-3 text-right tabular-nums">{s.last_survey ? `${t_(s.last_survey.survey_t)} · ${s.last_survey.work_date}` : L("never", "belum")}</td>
              <td className={`pr-3 text-right tabular-nums ${s.last_survey?.flag === "WARN" ? "font-medium text-warning" : ""}`}>{s.last_survey?.diff_pct != null ? `${s.last_survey.diff_pct}%` : "–"}</td>
              <td className="text-right tabular-nums">{t_(s.ws_t)}</td></tr>)}</tbody>
          </table></div>
        </Card>
      )}

      <RecordList id="f:ev_stock_survey" title={L("Surveys", "Survey")} rows={surveys} cols={cols} sort={{ k: "work_date", dir: -1 }} onOpen={r => e.load(r)} canOpen={() => canPForm(info, "stock")} />
    </div>
  );
}

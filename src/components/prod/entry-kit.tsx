"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared save, edit and delete flow of the F06 to F09 entry forms (one local table each). A form gives its blank values,
// how a row is built from them and back, and its checks; this keeps the same behaviour as F01 to F05: Block errors stop
// the save, Warn messages save and stay visible, a change after submit needs a reason, delete is a soft delete.
import { L } from "@/lib/core/lang.js";
import { useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Field, Msgs, txt } from "../form-kit";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import { dataChanged, prod, type PInfo } from "@/lib/prod-boot";
import { editable } from "./unit-form";

export type Checked = { e: string[]; w: string[] };
type Opts<F> = {
  tbl: string; blank: () => F;
  toRow: (f: F, base: any) => any;      // base = the row being edited, or a new id, client id and draft status
  fromRow: (r: any) => F;
  check: (r: any, f: F, rec: any | null) => Checked;
  done: (r: any) => string;              // short text for the "Saved" message
  after?: (r: any) => void;              // remember sticky values
};

export function useEntry<F extends Record<string, any>>(o: Opts<F>) {
  const toast = useToast(), ask = useConfirm();
  const [rec, setRec] = useState<any | null>(null);
  const [f, setF] = useState<F>(o.blank);
  const [errors, setErrors] = useState<string[]>([]);
  const [warns, setWarns] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof F>(k: K, v: F[K]) => setF(p => ({ ...p, [k]: v }));
  const reset = (keepWarns: string[] = []) => { setRec(null); setF(o.blank()); setErrors([]); setWarns(keepWarns); setSaved(keepWarns.length > 0); };

  async function save() {
    const base = rec ?? { id: crypto.randomUUID(), client_id: crypto.randomUUID(), is_deleted: false, created_at: new Date().toISOString(), status: "draft" };
    const r = { ...o.toRow(f, base), edit_reason: txt((f as any).edit_reason ?? ""), device_time: new Date().toISOString() };
    const { e, w } = o.check(r, f, rec);
    if (rec && rec.status !== "draft" && rec.status !== "returned" && !r.edit_reason) e.push(L("A change after submit needs a reason.", "Perubahan setelah kirim perlu alasan."));
    setErrors(e); setWarns(w);
    if (e.length) return;
    const { D } = await prod();
    await D.saveRecord(o.tbl, r);
    o.after?.(r);
    dataChanged();
    if (w.length) toast(L(`Saved, but check this: ${w[0]}`, `Tersimpan, tetapi periksa ini: ${w[0]}`), "warn");
    else toast(L(`Saved on this device: ${o.done(r)}`, `Tersimpan di perangkat: ${o.done(r)}`));
    reset(w);
    if (w.length) requestAnimationFrame(() => document.getElementById("entry-warn")?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }
  async function remove() {
    if (!rec || !await ask(L("Delete this entry?", "Hapus data ini?"), { title: L("Delete data?", "Hapus data?"), ok: L("Delete", "Hapus"), danger: true })) return;
    const { D } = await prod();
    await D.saveRecord(o.tbl, { ...rec, is_deleted: true });
    dataChanged(); toast(L("Deleted", "Dihapus")); reset();
  }
  const load = (r: any) => { setRec(r); setF(o.fromRow(r)); setErrors([]); setWarns([]); setSaved(false); window.scrollTo({ top: 0, behavior: "smooth" }); };
  return { f, set, setF, rec, isEdit: !!rec, errors, warns, saved, save, remove, load, reset };
}

/** The card around a form: title, locked notice, reason for a change after submit, messages and the buttons. */
export function EntryCard({ id, title, addLabel, info, e, children }: { id: string; title: string; addLabel: string; info: PInfo; e: ReturnType<typeof useEntry<any>>; children: React.ReactNode }) {
  const dis = e.isEdit && !editable(info, e.rec);
  return (
    <form onSubmit={ev => { ev.preventDefault(); e.save(); }} autoComplete="off" id={id}>
      <Card>
        <CardTitle>{e.isEdit ? L("Edit", "Ubah") : L("New", "Baru")} · {title}</CardTitle>
        <fieldset disabled={dis} className="flex min-w-0 flex-col gap-4">
          {children}
          {e.isEdit && e.rec.status !== "draft" && e.rec.status !== "returned" && <Field label={L("Reason for the change *", "Alasan perubahan *")}><Input name="edit_reason" value={e.f.edit_reason ?? ""} onChange={ev => e.set("edit_reason", ev.target.value)} /></Field>}
        </fieldset>
        {dis && <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("This record is already submitted. Ask your supervisor to return it before you change it.", "Catatan ini sudah dikirim. Minta atasan mengembalikannya sebelum diubah.")}</div>}
        {e.saved && e.warns.length > 0 && <div id="entry-warn" className="text-sm font-medium text-warning">{L("Saved, but check this:", "Tersimpan, tetapi periksa ini:")}</div>}
        <Msgs errors={e.errors} warns={e.warns} />
        {!dis && (
          <div className="flex flex-wrap gap-3">
            <button type="submit" id="b-save" className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{e.isEdit ? L("Save", "Simpan") : addLabel}</button>
            {e.isEdit && <button type="button" onClick={() => e.reset()} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{L("Cancel", "Batal")}</button>}
            {e.isEdit && <button type="button" onClick={e.remove} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md bg-destructive px-5 text-base font-medium text-destructive-foreground">{L("Delete", "Hapus")}</button>}
          </div>
        )}
      </Card>
    </form>
  );
}

export function Tile({ label, value, tone }: { label: string; value: string; tone?: "warn" | "bad" }) {
  return <div className="rounded-lg border bg-card px-3 py-2"><div className="text-xs text-muted-foreground">{label}</div><div className={`text-lg font-semibold tabular-nums ${tone === "bad" ? "text-danger" : tone === "warn" ? "text-warning" : ""}`}>{value}</div></div>;
}

/** Whole number 0 or more from a text box ("" = empty). */
export const intOk = (v: string) => v.trim() !== "" && Number.isInteger(Number(v)) && Number(v) >= 0;
/** Number from a text box, null when empty. */
export const numOr = (v: string) => (v.trim() === "" ? null : Number(v));
/** Options of a local list, alphabetical by label. */
export const listOpts = (lists: any[], key: string) => lists.filter((l: any) => l.list_key === key).sort((a: any, b: any) => (a.label || a.code).localeCompare(b.label || b.code, undefined, { numeric: true, sensitivity: "base" }));

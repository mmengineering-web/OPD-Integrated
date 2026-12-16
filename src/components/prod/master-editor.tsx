"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L } from "@/lib/core/lang.js";
import { useEffect, useMemo, useState } from "react";
import { Card, CardTitle } from "../ui/card";
import { Input, Select } from "../ui/input";
import { Field, Msgs } from "../form-kit";
import { RecordList, type Col } from "../record-list";
import { useToast } from "../toast";
import { dataChanged, prod, useRows, type PInfo } from "@/lib/prod-boot";

/**
 * One generic editor for every master-data table (units, locations, codes, foremen, truck factors ...).
 * A site admin adds and edits rows; nothing is deleted, a row is made inactive instead, so old records keep their meaning.
 * The same editor serves every site: only the rows differ.
 */
export type FieldDef = {
  k: string; label: string; type?: "text" | "number" | "date" | "select" | "check"; required?: boolean; step?: string; hint?: string;
  options?: { v: string; t: string }[] | ((row: any, all: Record<string, any[]>) => { v: string; t: string }[]);
  def?: any; keepEmpty?: boolean; readOnlyOnEdit?: boolean; showIf?: (row: any) => boolean; upper?: boolean;
};
export type TableDef = {
  tbl: string; title: string; hint?: string; fields: FieldDef[]; pk: string[]; uuid?: boolean;
  cols: (all: Record<string, any[]>) => Col[]; fixed?: Record<string, any>;                 // fixed: values every row of this view carries (a list key)
  filter?: (r: any) => boolean; extraTables?: string[]; check?: (row: any, rows: any[], editing: boolean) => string[];
  inactive?: boolean;                                                                    // table has no is_active column: rows cannot be switched off
};

const blank = (d: TableDef) => ({ ...Object.fromEntries(d.fields.map(f => [f.k, f.def ?? (f.type === "check" ? false : "")])), ...(d.fixed ?? {}) });

export function MasterEditor({ def, info }: { def: TableDef; info: PInfo }) {
  const toast = useToast();
  const { rows } = useRows<any>(def.tbl, def.filter);
  const [all, setAll] = useState<Record<string, any[]>>({});
  const [row, setRow] = useState<any>(() => blank(def));
  const [editing, setEditing] = useState<any | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const { D } = await prod();
      const names = def.extraTables ?? [];
      const out: Record<string, any[]> = {};
      for (const n of names) out[n] = (await D.db[n].toArray()).filter((r: any) => !r.is_deleted);
      if (live) setAll(out);
    };
    load(); window.addEventListener("prod-data", load);
    return () => { live = false; window.removeEventListener("prod-data", load); };
  }, [def]);

  const reset = () => { setEditing(null); setRow(blank(def)); setErrors([]); };
  const set = (k: string, v: any) => setRow((r: any) => ({ ...r, [k]: v }));
  const cols = useMemo(() => def.cols(all), [def, all]);
  const keyOf = (r: any) => def.pk.map(k => String(r[k] ?? "")).join("|");
  const listRows = useMemo(() => rows.map(r => ({ ...r, id: r.id ?? keyOf(r), __k: keyOf(r) })), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const canEdit = info.can_admin;

  async function save() {
    const out: any = { ...row, ...(def.fixed ?? {}) };
    const errs: string[] = [];
    for (const f of def.fields) {
      if (f.showIf && !f.showIf(out)) { out[f.k] = null; continue; }
      let v = out[f.k];
      if (f.type === "number") v = v === "" || v == null ? null : Number(v);
      else if (f.type === "check") v = !!v;
      else v = typeof v === "string" ? v.trim() : v;
      if (f.upper && typeof v === "string") v = v.toUpperCase();
      if (v === "" && !f.keepEmpty) v = null;
      out[f.k] = v;
      if (f.required && (v == null || v === "")) errs.push(L(`${f.label} is required.`, `${f.label} wajib diisi.`));
      if (f.type === "number" && v != null && isNaN(v)) errs.push(L(`${f.label} must be a number.`, `${f.label} harus angka.`));
    }
    const { D } = await prod();
    if (def.uuid && !out.id) out.id = crypto.randomUUID();
    if (!editing && (await D.db[def.tbl].toArray()).some((r: any) => keyOf(r) === keyOf(out))) errs.push(L("This entry already exists.", "Data ini sudah ada."));
    errs.push(...(def.check?.(out, rows, !!editing) ?? []));
    setErrors(errs);
    if (errs.length) return;
    if (!def.inactive && out.is_active == null) out.is_active = true;
    await D.saveRecord(def.tbl, out);
    dataChanged(); toast(L("Saved on this device", "Tersimpan di perangkat")); reset();
  }
  async function toggle(r: any) {
    const { D } = await prod();
    await D.saveRecord(def.tbl, { ...r, is_active: !r.is_active });
    dataChanged();
  }

  const visible = def.fields.filter(f => !f.showIf || f.showIf(row));
  return (
    <div className="flex flex-col gap-5">
      {canEdit ? (
        <form onSubmit={e => { e.preventDefault(); save(); }} autoComplete="off">
          <Card>
            <CardTitle>{editing ? L("Edit", "Ubah") : L("Add", "Tambah")} · {def.title}</CardTitle>
            {def.hint && <p className="-mt-2 text-sm text-muted-foreground">{def.hint}</p>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map(f => {
                const dis = !!editing && (f.readOnlyOnEdit ?? def.pk.includes(f.k));
                const opts = typeof f.options === "function" ? f.options(row, all) : f.options;
                return (
                  <Field key={f.k} label={f.label + (f.required ? " *" : "")} hint={f.hint}>
                    {f.type === "select" ? <Select name={f.k} value={row[f.k] ?? ""} disabled={dis} onChange={e => set(f.k, e.target.value)}><option value="">{L("Select", "Pilih")}</option>{(opts ?? []).map(o => <option key={o.v} value={o.v}>{o.t}</option>)}</Select>
                      : f.type === "check" ? <label className="flex h-[var(--control-h)] items-center gap-2"><input type="checkbox" className="size-5 accent-[var(--primary)]" checked={!!row[f.k]} onChange={e => set(f.k, e.target.checked)} />{L("Yes", "Ya")}</label>
                      : <Input name={f.k} type={f.type ?? "text"} step={f.step} disabled={dis} value={row[f.k] ?? ""} autoCapitalize={f.upper ? "characters" : undefined} onChange={e => set(f.k, e.target.value)} />}
                  </Field>
                );
              })}
            </div>
            <Msgs errors={errors} warns={[]} />
            <div className="flex flex-wrap gap-3">
              <button type="submit" className="inline-flex h-[var(--control-h-lg)] flex-1 items-center justify-center rounded-md bg-gradient-to-b from-[color-mix(in_srgb,var(--primary)_86%,#fff)] to-primary px-6 text-base font-medium text-primary-foreground shadow-sm">{L("Save", "Simpan")}</button>
              {editing && <button type="button" onClick={reset} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{L("Cancel", "Batal")}</button>}
              {editing && !def.inactive && <button type="button" onClick={() => { toggle(editing); reset(); }} className="inline-flex h-[var(--control-h-lg)] items-center rounded-md border border-input bg-card px-5 text-base font-medium">{editing.is_active ? L("Switch off", "Nonaktifkan") : L("Switch on", "Aktifkan")}</button>}
            </div>
          </Card>
        </form>
      ) : <div className="rounded-md border border-[var(--warning-border)] bg-[var(--warning-bg)] px-3 py-2 text-sm text-warning">{L("Only a site admin can change settings.", "Hanya site admin yang bisa mengubah pengaturan.")}</div>}
      <RecordList id={`m:${def.tbl}:${def.title}`} title={def.title} rows={listRows} cols={cols} sort={cols[0] ? { k: cols[0].k, dir: 1 } : undefined}
        onOpen={canEdit ? r => { const o = rows.find(x => keyOf(x) === r.__k); if (!o) return; setEditing(o); setRow({ ...blank(def), ...o }); setErrors([]); window.scrollTo({ top: 0, behavior: "smooth" }); } : null} />
    </div>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
// Production entry: lazy loader for the production core (local database, engine, defaults) and small helpers shared by the forms.
// Browser only. Same idea as lib/boot.ts for Exploration, but no site is hard-coded: a site is just a code.
import { useCallback, useEffect, useState } from "react";
import { L } from "@/lib/core/lang.js";

export type PCore = { D: any; C: any; defs: any };
let p: Promise<PCore> | null = null;
export function prod(): Promise<PCore> {
  if (!p) p = Promise.all([import("./prod/db.js"), import("./prod/calc.js"), import("./prod/defs.js")]).then(([D, C, defs]) => ({ D, C, defs }) as PCore);
  return p;
}

/** Who is using the site and what they may do. mode "local" = the site has no server project yet: data stays on this device. */
export type PInfo = {
  site: string; mode: "local" | "server"; email: string | null; name: string; role: string; role_label: string;
  can_write: boolean; can_admin: boolean; forms: string[] | null;
};
export const canPForm = (i: PInfo | null, f: string) => !!i?.can_write && (!i.forms || i.forms.includes(f));

/** Open the local database of a site and fill empty starter lists (activity codes, shifts, materials, settings). Starter rows are not queued for sending. */
export async function openProdSite(site: string) {
  const { D, defs } = await prod();
  if (D.db?.name !== `production_${site}`) D.openDb(site);
  const db = D.db;
  if (!(await db.pd_activity_code.count())) {
    await db.pd_activity_code.bulkPut(defs.DEFAULT_ACTIVITY_CODES.map(({ en, id, ...r }: any) => ({ ...r, label: en })));   // eslint-disable-line @typescript-eslint/no-unused-vars
  }
  // a starter list is added when the site has none of it yet (a list added in a later version reaches older devices too)
  const haveLists = new Set((await db.pd_list_item.toArray()).map((r: any) => r.list_key));
  const rows = Object.entries(defs.DEFAULT_LISTS).filter(([k]) => !haveLists.has(k)).flatMap(([k, items]: any) => items.map((x: any, i: number) => ({ list_key: k, code: x.code, label: x.label, parent_code: null, sort_order: (i + 1) * 10, is_active: true })));
  if (rows.length) await db.pd_list_item.bulkPut(rows);
  const have = new Set((await db.pd_setting.toArray()).map((r: any) => r.key));
  const miss = Object.entries(defs.DEFAULT_SETTINGS).filter(([k]) => !have.has(k)).map(([k, v]) => ({ key: k, value: String(v) }));
  if (miss.length) await db.pd_setting.bulkPut(miss);
}

// ---- change notice: a form saved something, lists and figures reload ----
export const dataChanged = () => window.dispatchEvent(new Event("prod-data"));

/** All rows of a local table, reloaded when anything is saved. Never returns deleted rows. */
export function useRows<T = any>(tbl: string, filter?: (r: T) => boolean): { rows: T[]; ready: boolean } {
  const [rows, setRows] = useState<T[]>([]);
  const [ready, setReady] = useState(false);
  const load = useCallback(async () => {
    const { D } = await prod();
    if (!D.db) return;
    const all: T[] = await D.db[tbl].toArray();
    setRows(all.filter((r: any) => !r.is_deleted && (!filter || filter(r))));
    setReady(true);
  }, [tbl]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); window.addEventListener("prod-data", load); return () => window.removeEventListener("prod-data", load); }, [load]);
  return { rows, ready };
}

// ---- time helpers (the foreman types HH:MM; the database stores a full timestamp) ----
export const ymd = (d: Date) => d.toLocaleDateString("sv-SE");
export const hhmm = (iso: string) => (iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "");
export const toIso = (date: string, time: string) => new Date(`${date}T${time}:00`).toISOString();
/** A clock time inside a shift: a time earlier than the shift start belongs to the next day (night shift past midnight). */
export function atShiftTime(shiftStartIso: string, time: string) {
  const s = new Date(shiftStartIso);
  const c = new Date(`${ymd(s)}T${time}:00`);
  if (c.getTime() < s.getTime()) c.setDate(c.getDate() + 1);
  return c.toISOString();
}
export const fmtH = (h: number | null | undefined) => (h == null || isNaN(h) ? "–" : String(Math.round(h * 100) / 100));
export const fmtPct = (v: number | null | undefined) => (v == null ? "–" : `${v.toFixed(1)}%`);

/** Label of a code from a starter list: shown in the chosen language while the admin has not renamed it. */
export function activityLabel(row: any, defs: any) {
  const d = defs?.DEFAULT_ACTIVITY_CODES?.find((x: any) => x.code === row?.code);
  return d && d.en === row.label ? L(d.en, d.id) : row?.label ?? "";
}

export const CAT_LABEL = (c: string) => ({ E: L("Effective", "Efektif"), D: L("Delay", "Delay"), B: L("Breakdown", "Breakdown"), X: L("Not scheduled", "Tidak dijadwalkan") }[c] ?? c);

/** Alphabetical order (numbers inside names sort naturally: DT-2 before DT-10). Default order for every dropdown. */
export const az = <T,>(rows: T[], key: (r: T) => string): T[] => [...rows].sort((a, b) => key(a).localeCompare(key(b), undefined, { numeric: true, sensitivity: "base" }));

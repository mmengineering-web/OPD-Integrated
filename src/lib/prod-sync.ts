/* eslint-disable @typescript-eslint/no-explicit-any */
// Production sync in the browser: runs src/lib/prod/sync.js for the open site with the portal's stored session.
// Runs when the site opens, shortly after a save, when the device comes back online or the tab is shown again,
// and every 5 minutes. One run at a time. Sites in local test mode never start it.
import { L } from "@/lib/core/lang.js";
import { PROJECTS } from "@/lib/opd/config.js";
import { makeClient } from "@/lib/opd/session.js";
import { dataChanged, prod } from "@/lib/prod-boot";

export type SyncFail = { tbl: string; rec_id: string; err: string };
export type SyncState = { running: boolean; last: string | null; error: string; failed: SyncFail[] };

const lastKey = (site: string) => `prod_last_sync_${site}`;
let state: SyncState = { running: false, last: null, error: "", failed: [] };
const subs = new Set<(s: SyncState) => void>();
const set = (p: Partial<SyncState>) => { state = { ...state, ...p }; subs.forEach((f) => f(state)); };
/** Subscribe before startProdSync: its first state change reaches the listener. */
export const onSync = (f: (s: SyncState) => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Start syncing one site. Returns the stop function (switching site or leaving the page). */
export function startProdSync(site: string): () => void {
  const project: any = PROJECTS.find((p: any) => p.module === "production" && p.site === site);
  if (!project) return () => {};
  const client = makeClient(project);
  let alive = true, offline = false, timer: ReturnType<typeof setTimeout> | undefined;
  set({ running: false, error: "", failed: [], last: localStorage.getItem(lastKey(site)) });

  const failedList = async () => {
    const { D } = await prod();
    return D.db?.name === `production_${site}` ? (await D.db.outbox.toArray()).filter((o: any) => o.err).map((o: any) => ({ tbl: o.tbl, rec_id: String(o.rec_id), err: o.err })) : [];
  };
  const run = async () => {
    if (!alive || state.running || !navigator.onLine) return;
    const { D } = await prod();
    if (D.db?.name !== `production_${site}`) return;            // the open database must be this site's, never another's
    set({ running: true, error: "" });
    try {
      const { data } = await client.auth.getSession();
      if (!data.session) throw Object.assign(new Error("no session"), { status: 401 });
      const S = await import("./prod/sync.js");
      await S.syncOnce(D, client);
      const now = new Date().toISOString();
      localStorage.setItem(lastKey(site), now);
      set({ last: now }); offline = false;
    } catch (e: any) {
      const S = await import("./prod/sync.js");
      offline = S.isNet(e);                                     // unreachable: wait for the next online event or the 5-minute run
      set({ error: S.isAuth(e) ? L("Your sign-in has expired. Sign out and sign in again; your entries are safe on this device.", "Sesi login habis. Keluar lalu masuk lagi; data Anda aman di perangkat ini.")
        : S.isNet(e) ? "" : String(e?.message || e) });
    } finally {
      if (alive) { set({ running: false, failed: await failedList() }); dataChanged(); }
    }
  };
  // after a save: run when something new is waiting (refused rows alone do not start a run, or a pull would loop)
  const soon = async () => {
    const { D } = await prod();
    if (!D.db || state.running || offline) return;
    const waiting = (await D.db.outbox.toArray()).some((o: any) => !o.err);
    if (waiting) { clearTimeout(timer); timer = setTimeout(run, 1500); }
  };
  const vis = () => { if (document.visibilityState === "visible") run(); };
  window.addEventListener("prod-data", soon);
  window.addEventListener("online", run);
  document.addEventListener("visibilitychange", vis);
  const every = setInterval(run, 5 * 60 * 1000);
  runNow = run;
  run();
  return () => {
    alive = false; runNow = null; clearTimeout(timer); clearInterval(every);
    window.removeEventListener("prod-data", soon); window.removeEventListener("online", run); document.removeEventListener("visibilitychange", vis);
  };
}

let runNow: (() => Promise<void>) | null = null;
/** Run now (the Send button). */
export const syncNow = () => runNow?.();

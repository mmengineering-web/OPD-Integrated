"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L, lang, setLang } from "@/lib/core/lang.js";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertTriangle, ClipboardList, CloudRain, Database, Download, Ellipsis, FileSpreadsheet, FlaskConical, Fuel, Layers, MapPin, Moon, RefreshCw, Route, Search, Settings, ShieldAlert, Truck, Timer, Users, Wifi, WifiOff, LogOut } from "lucide-react";
import { Shell, type SideExtra } from "../opd/shell";
import { PageSkeleton } from "../opd/app-frame";
import { Breadcrumb } from "../opd/breadcrumb";
import { ToastProvider } from "../toast";
import { ConfirmProvider } from "../confirm";
import { Card } from "../ui/card";
import { Button } from "../ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../ui/command";
import { UnitForm } from "./unit-form";
import { TimeForm } from "./time-form";
import { TripForm } from "./trip-form";
import { FuelForm } from "./fuel-form";
import { WeatherForm } from "./weather-form";
import { SamplesForm } from "./samples-form";
import { StockForm } from "./stock-form";
import { HseForm } from "./hse-form";
import { ManpowerForm } from "./manpower-form";
import { ReportForm } from "./report-form";
import { ProdImport, ProdRawDownload, ProdRecords } from "./data-views";
import { SettingsView } from "./settings-view";
import { PROJECTS } from "@/lib/opd/config.js";
import { ROLE_LABEL, canEditMaster, canInput, isConfigured, projectAccess } from "@/lib/opd/auth-core.js";
import { loadAccess, logoutAll } from "@/lib/opd/session.js";
import { useTheme } from "@/lib/ui-state";
import { openProdSite, prod, type PInfo } from "@/lib/prod-boot";
import { FORMS } from "@/lib/prod/defs.js";
import { LOCAL_TEST_SITES } from "@/lib/prod/sites.js";
import { onSync, startProdSync, syncNow, type SyncState } from "@/lib/prod-sync";
import { cn } from "@/lib/utils";

type Access = NonNullable<ReturnType<typeof loadAccess>>;
type SiteRow = { site: string; configured: boolean; usable: boolean; role: string | null; forms: string[] | null };

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = { AlertTriangle, Truck, Timer, Route, Fuel, CloudRain, FlaskConical, Layers, ShieldAlert, Users, ClipboardList, Database, Download, FileSpreadsheet, RefreshCw, Settings, Wifi, WifiOff };
const Ico = ({ name, className }: { name: string; className?: string }) => { const C = ICONS[name] ?? Layers; return <C className={className} />; };

// Same groups as Exploration Data Entry: Input (the entry forms F01 to F09), Data, System.
// The F10 daily foreman report is the Report tab of the Data group (it is read from the forms, nothing is typed).
const FORM_ICON = ["Truck", "Timer", "Route", "Fuel", "CloudRain", "FlaskConical", "Layers", "ShieldAlert", "Users"];
const TABS: { key: string; label: string; group: string; icon: string; admin?: boolean; write?: boolean }[] = [
  ...FORMS.filter((f: any) => f.key !== "report").map((f: any, i: number) => ({ key: f.key, label: `${f.code} · ${L(f.en, f.id)}`, group: "Input", icon: FORM_ICON[i] })),
  { key: "import", label: "Import Data", group: "Data", icon: "FileSpreadsheet", write: true },
  { key: "report", label: L("Report", "Laporan"), group: "Data", icon: "ClipboardList" },
  { key: "records", label: "Data Records", group: "Data", icon: "Database" },
  { key: "raw", label: "Download RAW Data", group: "Data", icon: "Download" },
  { key: "settings", label: L("Settings", "Pengaturan"), group: L("System", "Sistem"), icon: "Settings", admin: true },
];

// which form a refused row came from, for the list of entries the server did not take
const FROM: Record<string, () => string> = {
  ev_unit_shift: () => L("F01 Unit shift", "F01 Shift unit"), ev_activity: () => L("F02 Time log", "F02 Log waktu"), ev_trip: () => L("F03 Trips", "F03 Ritase"),
  ev_fuel_issue: () => L("F04 Fuel issue", "F04 Pengisian BBM"), ev_fuel_receipt: () => L("F04 Fuel receipt", "F04 Penerimaan BBM"), ev_fuel_dip: () => L("F04 Tank dip", "F04 Dip tangki"),
  ev_rain_gauge: () => L("F05 Rain gauge", "F05 Penakar hujan"), ev_sample: () => L("F06 Sample", "F06 Sampel"), ev_assay: () => L("F06 Lab result", "F06 Hasil lab"),
  ev_stock_survey: () => L("F07 Stockpile survey", "F07 Survey stockpile"), ev_hse_day: () => L("F08 HSE counts", "F08 Hitungan HSE"), ev_hazard: () => L("F08 Hazard", "F08 Hazard"),
  ev_manpower: () => L("F09 Manpower", "F09 Manpower"), ev_work_progress: () => L("F09 Works progress", "F09 Progres pekerjaan"),
};
const fromLabel = (tbl: string) => FROM[tbl]?.() ?? L(`Settings (${tbl})`, `Pengaturan (${tbl})`);

const subOnline = (f: () => void) => { window.addEventListener("online", f); window.addEventListener("offline", f); return () => { window.removeEventListener("online", f); window.removeEventListener("offline", f); }; };

function sitesFor(access: Access): SiteRow[] {
  const local = LOCAL_TEST_SITES as string[];
  const server = PROJECTS.filter((p: any) => p.module === "production" && p.scope === "site" && isConfigured(p) && !local.includes(p.site))
    .map((p: any) => { const a = projectAccess(access, p.id); return { site: p.site as string, configured: true, usable: a.usable, role: a.role as string | null, forms: (a.forms as string[] | null) ?? null }; })
    .filter(s => s.usable);
  // sites in src/lib/prod/sites.js open in local test mode, even when their project is already configured
  return [...server, ...local.map(c => ({ site: c, configured: false, usable: true, role: null, forms: null }))];
}
function infoFor(s: SiteRow, access: Access): PInfo {
  if (!s.configured) return { site: s.site, mode: "local", email: access.email, name: access.name, role: "site_admin", role_label: L("Local test mode", "Mode uji lokal"), can_write: true, can_admin: true, forms: null };
  const role = s.role ?? "viewer";
  return { site: s.site, mode: "server", email: access.email, name: access.name, role, role_label: ROLE_LABEL[role as keyof typeof ROLE_LABEL] ?? role, can_write: canInput(role), can_admin: canEditMaster(role), forms: s.forms };
}

export function ProductionEntry() {
  const [access, setAccess] = useState<Access | null | undefined>(undefined);
  useEffect(() => {
    const a = loadAccess();
    if (!a?.ok) { location.replace(`/login/?next=${encodeURIComponent(location.pathname)}`); return; }
    setAccess(a);
  }, []);
  if (!access) return <PageSkeleton />;
  return <ToastProvider><ConfirmProvider><Main access={access} /></ConfirmProvider></ToastProvider>;
}

function Main({ access }: { access: Access }) {
  const sites = useMemo(() => sitesFor(access), [access]);
  const [site, setSite] = useState<string>(() => {
    let c: string | null = null; try { c = localStorage.getItem("prod_last_site"); } catch {}
    const w = new URLSearchParams(location.search).get("site")?.toUpperCase();
    return [w, c].find(x => x && sites.some(s => s.site === x)) ?? sites[0]?.site ?? "";
  });
  const row = sites.find(s => s.site === site);
  const info = useMemo(() => (row ? infoFor(row, access) : null), [row, access]);
  const [ready, setReady] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const tabs = useMemo(() => TABS.filter(t => (!t.admin || info?.can_admin) && (!t.write || info?.can_write)), [info]);
  const [tab, setTab] = useState<string>(() => { try { return localStorage.getItem("prod_last_tab") || "unit"; } catch { return "unit"; } });
  const [pal, setPal] = useState(false);
  const { toggle: toggleTheme } = useTheme();

  useEffect(() => { let live = true; setReady(null); openProdSite(site).then(() => live && setReady(site)); return () => { live = false; }; }, [site]);
  // server sites send and pull once their local database is open; local test sites never do
  const [sync, setSync] = useState<SyncState | null>(null);
  const online = useSyncExternalStore(subOnline, () => navigator.onLine, () => true);
  const serverMode = info?.mode === "server";
  useEffect(() => {
    if (!serverMode || ready !== site) return;
    const off = onSync(setSync), stop = startProdSync(site);
    return () => { stop(); off(); setSync(null); };
  }, [serverMode, ready, site]);
  useEffect(() => {
    const count = async () => { const { D } = await prod(); if (D.db) setPending(await D.db.outbox.count()); };
    count(); window.addEventListener("prod-data", count);
    return () => window.removeEventListener("prod-data", count);
  }, [ready]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPal(p => !p); } };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, []);

  const go = useCallback((k: string) => { setTab(k); try { localStorage.setItem("prod_last_tab", k); } catch {} setPal(false); window.scrollTo({ top: 0 }); }, []);
  const choose = (s: string) => { setSite(s); try { localStorage.setItem("prod_last_site", s); } catch {} history.replaceState(null, "", `?site=${s}`); };
  const logout = async () => { await logoutAll(); location.replace("/"); };
  const account = { label: `${access.name} · ${info?.role_label ?? ""}`, signOut: logout, portal: true, signOutLabel: "Sign out" };

  const groups = useMemo(() => { const m = new Map<string, typeof tabs>(); tabs.forEach(t => m.set(t.group, [...(m.get(t.group) ?? []), t])); return [...m.entries()]; }, [tabs]);
  const cur = tabs.find(t => t.key === tab) ?? tabs[0];

  const sideExtra: SideExtra = ({ collapsed }) => groups.map(([g, items]) => (
    <div key={g} className="flex flex-col gap-0.5">
      {!collapsed && <div className="px-2 pb-0.5 pt-2 text-[.6875rem] font-semibold uppercase tracking-wider text-muted-foreground">{g}</div>}
      {items.map(t => (
        <button key={t.key} data-t={t.key} aria-current={t.key === tab ? "page" : undefined} onClick={() => go(t.key)} title={t.label} aria-label={t.label}
          className={cn("nudge relative flex items-center rounded-md text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground", collapsed ? "size-10 justify-center" : "min-h-9 gap-2.5 px-2.5", t.key === tab && "bg-accent font-medium text-foreground")}>
          <Ico name={t.icon} className={cn("size-4 shrink-0", t.key === tab && "text-brand")} />{!collapsed && t.label}
        </button>
      ))}
    </div>
  ));

  if (!info) return <Shell active="production" access={access} account={account} path="/production/entry/"><Card className="mx-auto mt-8 max-w-[34rem] p-8 text-center"><h1 className="font-serif text-2xl font-medium">{L("No production site to open", "Tidak ada site produksi")}</h1><p className="text-sm text-muted-foreground">{L("Your accounts do not open a production site yet.", "Akun Anda belum bisa membuka site produksi.")}</p></Card></Shell>;

  // same states, words and colours as the Exploration chip; local test sites keep their own "local only" chip
  const warn = "text-warning border-[var(--warning-border)] bg-[var(--warning-bg)]";
  const chip = info.mode === "local" ? { t: L(`local only · ${pending} saved on this device`, `lokal saja · ${pending} tersimpan di perangkat`), s: L(`local · ${pending}`, `lokal · ${pending}`), c: warn, i: "WifiOff" }
    : sync?.error ? { t: "error sync", s: "error", c: "text-danger border-[var(--danger-border)] bg-[var(--danger-bg)]", i: "AlertTriangle" }
    : !online ? { t: L(`offline · ${pending} waiting`, `offline · ${pending} menunggu`), s: pending ? L(`${pending} waiting`, `${pending} menunggu`) : "offline", c: warn, i: "WifiOff" }
    : sync?.running ? { t: L("sending…", "mengirim…"), s: L("sending…", "kirim…"), c: "text-info border-[var(--info-border)] bg-[var(--info-bg)]", i: "RefreshCw" }
    : { t: `online · ${pending} pending`, s: pending ? `${pending} pending` : "online", c: "text-success border-[var(--success-border)] bg-[var(--success-bg)]", i: "Wifi" };
  const chipKey = `${info.mode}-${online}-${!!sync?.running}-${pending}-${!!sync?.error}`;

  return (
    <>
      <Shell active="production" access={access} account={account} path="/production/entry/" sideExtra={sideExtra} mainClass="pb-[calc(var(--tabbar-h)+var(--safe-b)+1.5rem)] lg:pb-10"
        mobileBar={
          <nav className="fixed inset-x-0 bottom-0 z-[20] flex h-[calc(var(--tabbar-h)+var(--safe-b))] w-full max-w-full items-stretch border-t bg-card pb-[var(--safe-b)] lg:hidden" aria-label="Tab">
            {tabs.slice(0, 4).map(t => (
              <button key={t.key} onClick={() => go(t.key)} aria-current={t.key === tab ? "page" : undefined} aria-label={t.label}
                className={cn("flex min-w-0 flex-1 flex-col items-center justify-center gap-1 overflow-hidden text-[.6875rem] font-medium text-muted-foreground", t.key === tab && "text-foreground")}>
                <span className={cn("grid h-7 w-12 place-items-center rounded-full", t.key === tab && "bg-[color-mix(in_srgb,var(--primary)_16%,var(--card))] text-brand")}><Ico name={t.icon} className="size-5" /></span>
                {t.label.replace(/^F\d+ · /, "").split(" ")[0]}
              </button>
            ))}
            <button onClick={() => setPal(true)} className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[.6875rem] font-medium text-muted-foreground" aria-label={L("More", "Lainnya")}>
              <span className="grid h-7 w-12 place-items-center rounded-full"><Ellipsis className="size-5" /></span>{L("More", "Lainnya")}
            </button>
          </nav>
        }
        headerExtra={<>
          {sites.length > 1
            ? <select id="site-switch" value={site} aria-label={L("Change site", "Ganti site")} className="mr-1 h-8 rounded-md border bg-card px-2 text-xs font-medium" onChange={e => choose(e.target.value)}>{sites.map(s => <option key={s.site} value={s.site}>{s.site}</option>)}</select>
            : <span id="site-chip" className="mr-1 inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 font-mono text-xs font-semibold text-primary-foreground"><MapPin className="size-3" aria-hidden />{info.site}</span>}
          <motion.span key={chipKey} initial={{ scale: 0.92, opacity: 0.6 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 500, damping: 22 }}
            className={cn("mr-1 inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-medium", chip.c)} id="sync-chip"><Ico name={chip.i} className={cn("size-3", sync?.running && "animate-spin")} /><span className="sm:hidden">{chip.s}</span><span className="hidden sm:inline">{chip.t}</span></motion.span>
          <Button variant="ghost" size="sm" onClick={() => setPal(true)} aria-label={L("Search or run a command", "Cari atau buka perintah")} id="b-pal"><Search /><kbd className="hidden rounded border bg-muted px-1.5 font-mono text-[.6875rem] text-muted-foreground sm:inline">Ctrl K</kbd></Button>
          {info.mode === "server" && <Button variant="ghost" size="icon" id="b-sync" disabled={sync?.running} onClick={() => syncNow()} aria-label={L("Sync now", "Sync sekarang")}><RefreshCw /></Button>}
          <Button variant="ghost" size="sm" id="b-lang" onClick={() => setLang(lang() === "en" ? "id" : "en")} aria-label={L("Switch to Indonesian", "Ganti ke bahasa Inggris")}>{lang() === "en" ? "ID" : "EN"}</Button>
        </>}>
        <Breadcrumb className="mb-4" items={[{ label: "Home", href: "/" }, { label: "Production", href: "/production/" }, { label: "Data Entry", href: undefined }, { label: cur?.label ?? info.site }]} />
        {info.mode === "local" && (
          <div className="mb-4 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-sm text-warning" id="local-strip" role="status">
            {L("Local test mode. ", "Mode uji lokal. ")}<b className="font-mono">{info.site}</b> {L("has no server project yet, so everything you enter stays on this device and is not sent anywhere.", "belum punya project server, jadi semua yang Anda isi hanya ada di perangkat ini dan tidak dikirim ke mana pun.")}
          </div>
        )}
        {info.mode === "server" && sync?.error && <div className="mb-4 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-sm text-warning" role="status" id="sync-error">{sync.error}</div>}
        {info.mode === "server" && !!sync?.failed.length && (
          <div className="mb-4 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-danger" role="alert" id="sync-failed">
            <p className="font-medium">{L(`The server did not take ${sync.failed.length} entr${sync.failed.length === 1 ? "y" : "ies"}. Fix and save again; the rest was sent.`, `Server menolak ${sync.failed.length} data. Perbaiki lalu simpan lagi; data lain sudah terkirim.`)}</p>
            <ul className="mt-1 list-disc pl-5">{sync.failed.slice(0, 5).map(f => <li key={`${f.tbl}:${f.rec_id}`}><b>{fromLabel(f.tbl)}</b>: {f.err}</li>)}</ul>
            {sync.failed.length > 5 && <p className="mt-1">{L(`and ${sync.failed.length - 5} more`, `dan ${sync.failed.length - 5} lainnya`)}</p>}
          </div>
        )}
        <div className="mb-4 flex flex-wrap items-baseline gap-x-3"><h1 className="font-serif text-2xl font-medium tracking-tight">{cur?.label}</h1><span className="font-mono text-xs text-muted-foreground">{info.site}</span></div>
        {ready !== site ? <PageSkeleton /> : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={`${site}-${cur?.key}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }} data-tab={tab} id="view">
              {cur?.key === "unit" ? <UnitForm info={info} go={go} />
                : cur?.key === "time" ? <TimeForm info={info} go={go} />
                : cur?.key === "trips" ? <TripForm info={info} go={go} />
                : cur?.key === "fuel" ? <FuelForm info={info} go={go} />
                : cur?.key === "weather" ? <WeatherForm info={info} go={go} />
                : cur?.key === "samples" ? <SamplesForm info={info} go={go} />
                : cur?.key === "stock" ? <StockForm info={info} go={go} />
                : cur?.key === "hse" ? <HseForm info={info} go={go} />
                : cur?.key === "manpower" ? <ManpowerForm info={info} go={go} />
                : cur?.key === "report" ? <ReportForm info={info} go={go} />
                : cur?.key === "import" ? <ProdImport info={info} />
                : cur?.key === "records" ? <ProdRecords go={go} />
                : cur?.key === "raw" ? <ProdRawDownload info={info} />
                : <SettingsView info={info} />}
            </motion.div>
          </AnimatePresence>
        )}
      </Shell>
      <CommandDialog open={pal} onOpenChange={setPal}>
        <CommandInput placeholder={L("Search forms or commands…", "Cari form atau perintah…")} />
        <CommandList>
          <CommandEmpty>{L("No results.", "Tidak ada hasil.")}</CommandEmpty>
          {groups.map(([g, items]) => <CommandGroup key={g} heading={g}>{items.map(t => <CommandItem key={t.key} value={`${t.label} ${g}`} onSelect={() => go(t.key)}><Ico name={t.icon} />{t.label}{t.key === tab && <span className="ml-auto text-xs text-muted-foreground">{L("open", "dibuka")}</span>}</CommandItem>)}</CommandGroup>)}
          <CommandGroup heading={L("Actions", "Aksi")}>
            {info.mode === "server" && <CommandItem value="sync sekarang" onSelect={() => { syncNow(); setPal(false); }}><RefreshCw />{L("Sync now", "Sync sekarang")}</CommandItem>}
            <CommandItem value="ganti tema gelap terang" onSelect={() => { toggleTheme(); setPal(false); }}><Moon />{L("Change theme", "Ganti tema")}</CommandItem>
            <CommandItem value="keluar logout" onSelect={() => { setPal(false); logout(); }}><LogOut />{L("Sign out", "Keluar")}</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}

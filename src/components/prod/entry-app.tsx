"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { L, lang, setLang } from "@/lib/core/lang.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ClipboardList, CloudRain, Ellipsis, FlaskConical, Fuel, Layers, MapPin, Moon, Route, Search, Settings, ShieldAlert, Truck, Timer, Users, WifiOff, LogOut } from "lucide-react";
import { Shell, type SideExtra } from "../opd/shell";
import { PageSkeleton } from "../opd/app-frame";
import { Breadcrumb } from "../opd/breadcrumb";
import { ToastProvider } from "../toast";
import { ConfirmProvider } from "../confirm";
import { Card, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "../ui/command";
import { UnitForm } from "./unit-form";
import { TimeForm } from "./time-form";
import { TripForm } from "./trip-form";
import { FuelForm } from "./fuel-form";
import { WeatherForm } from "./weather-form";
import { SettingsView } from "./settings-view";
import { PROJECTS } from "@/lib/opd/config.js";
import { ROLE_LABEL, canEditMaster, canInput, isConfigured, projectAccess } from "@/lib/opd/auth-core.js";
import { loadAccess, logoutAll } from "@/lib/opd/session.js";
import { useTheme } from "@/lib/ui-state";
import { openProdSite, prod, type PInfo } from "@/lib/prod-boot";
import { FORMS } from "@/lib/prod/defs.js";
import { LOCAL_TEST_SITES } from "@/lib/prod/sites.js";
import { cn } from "@/lib/utils";

type Access = NonNullable<ReturnType<typeof loadAccess>>;
type SiteRow = { site: string; configured: boolean; usable: boolean; role: string | null; forms: string[] | null };

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = { Truck, Timer, Route, Fuel, CloudRain, FlaskConical, Layers, ShieldAlert, Users, ClipboardList, Settings };
const Ico = ({ name, className }: { name: string; className?: string }) => { const C = ICONS[name] ?? Layers; return <C className={className} />; };

// one entry per form (F01 to F10) plus Settings. `ready` forms exist; the others show where they sit in the build order.
const TABS: { key: string; label: string; group: string; icon: string; ready: boolean; admin?: boolean }[] = [
  ...FORMS.map((f: any, i: number) => ({ key: f.key, label: `${f.code} · ${L(f.en, f.id)}`, group: L("Input", "Input"), ready: ["unit", "time", "trips", "fuel", "weather"].includes(f.key), icon: ["Truck", "Timer", "Route", "Fuel", "CloudRain", "FlaskConical", "Layers", "ShieldAlert", "Users", "ClipboardList"][i] })),
  { key: "settings", label: L("Settings", "Pengaturan"), group: L("System", "Sistem"), icon: "Settings", ready: true, admin: true },
];

function sitesFor(access: Access): SiteRow[] {
  const server = PROJECTS.filter((p: any) => p.module === "production" && p.scope === "site" && isConfigured(p))
    .map((p: any) => { const a = projectAccess(access, p.id); return { site: p.site as string, configured: true, usable: a.usable, role: a.role as string | null, forms: (a.forms as string[] | null) ?? null }; })
    .filter(s => s.usable);
  // a site with no server project yet opens in local test mode (src/lib/prod/sites.js)
  const local = (LOCAL_TEST_SITES as string[]).filter(c => !PROJECTS.some((p: any) => p.module === "production" && p.site === c && isConfigured(p)))
    .map(c => ({ site: c, configured: false, usable: true, role: null, forms: null }));
  return [...server, ...local];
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
  const tabs = useMemo(() => TABS.filter(t => !t.admin || info?.can_admin), [info]);
  const [tab, setTab] = useState<string>(() => { try { return localStorage.getItem("prod_last_tab") || "unit"; } catch { return "unit"; } });
  const [pal, setPal] = useState(false);
  const { toggle: toggleTheme } = useTheme();

  useEffect(() => { let live = true; setReady(null); openProdSite(site).then(() => live && setReady(site)); return () => { live = false; }; }, [site]);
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
          className={cn("nudge relative flex items-center rounded-md text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground", collapsed ? "size-10 justify-center" : "min-h-9 gap-2.5 px-2.5", t.key === tab && "bg-accent font-medium text-foreground", !t.ready && "opacity-60")}>
          <Ico name={t.icon} className={cn("size-4 shrink-0", t.key === tab && "text-brand")} />{!collapsed && t.label}
        </button>
      ))}
    </div>
  ));

  if (!info) return <Shell active="production" access={access} account={account} path="/production/entry/"><Card className="mx-auto mt-8 max-w-[34rem] p-8 text-center"><h1 className="font-serif text-2xl font-medium">{L("No production site to open", "Tidak ada site produksi")}</h1><p className="text-sm text-muted-foreground">{L("Your accounts do not open a production site yet.", "Akun Anda belum bisa membuka site produksi.")}</p></Card></Shell>;

  const chip = info.mode === "local"
    ? { t: L(`local only · ${pending} saved on this device`, `lokal saja · ${pending} tersimpan di perangkat`), s: L(`local · ${pending}`, `lokal · ${pending}`) }
    : { t: L(`this device · ${pending} not sent yet`, `perangkat ini · ${pending} belum terkirim`), s: L(`${pending} unsent`, `${pending} belum kirim`) };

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
          <span id="sync-chip" className="mr-1 inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--warning-border)] bg-[var(--warning-bg)] px-2.5 text-xs font-medium text-warning"><WifiOff className="size-3" /><span className="sm:hidden">{chip.s}</span><span className="hidden sm:inline">{chip.t}</span></span>
          <Button variant="ghost" size="sm" onClick={() => setPal(true)} aria-label={L("Search or run a command", "Cari atau buka perintah")} id="b-pal"><Search /><kbd className="hidden rounded border bg-muted px-1.5 font-mono text-[.6875rem] text-muted-foreground sm:inline">Ctrl K</kbd></Button>
          <Button variant="ghost" size="sm" id="b-lang" onClick={() => setLang(lang() === "en" ? "id" : "en")} aria-label={L("Switch to Indonesian", "Ganti ke bahasa Inggris")}>{lang() === "en" ? "ID" : "EN"}</Button>
        </>}>
        <Breadcrumb className="mb-4" items={[{ label: "Home", href: "/" }, { label: "Production", href: "/production/" }, { label: L("Entry", "Input"), href: undefined }, { label: cur?.label ?? info.site }]} />
        {info.mode === "local" && (
          <div className="mb-4 rounded-lg border border-[var(--warning-border)] bg-[var(--warning-bg)] px-4 py-3 text-sm text-warning" id="local-strip" role="status">
            {L("Local test mode. ", "Mode uji lokal. ")}<b className="font-mono">{info.site}</b> {L("has no server project yet, so everything you enter stays on this device and is not sent anywhere.", "belum punya project server, jadi semua yang Anda isi hanya ada di perangkat ini dan tidak dikirim ke mana pun.")}
          </div>
        )}
        {info.mode === "server" && <div className="mb-4 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)] px-4 py-3 text-sm text-info" role="status">{L("Sending to the server is not switched on yet. What you enter is saved on this device.", "Pengiriman ke server belum aktif. Data yang Anda isi disimpan di perangkat ini.")}</div>}
        <div className="mb-4 flex flex-wrap items-baseline gap-x-3"><h1 className="font-serif text-2xl font-medium tracking-tight">{cur?.label}</h1><span className="font-mono text-xs text-muted-foreground">{info.site}</span></div>
        {ready !== site ? <PageSkeleton /> : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={`${site}-${cur?.key}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }} data-tab={tab} id="view">
              {cur?.key === "unit" ? <UnitForm info={info} go={go} />
                : cur?.key === "time" ? <TimeForm info={info} go={go} />
                : cur?.key === "trips" ? <TripForm info={info} go={go} />
                : cur?.key === "fuel" ? <FuelForm info={info} go={go} />
                : cur?.key === "weather" ? <WeatherForm info={info} go={go} />
                : cur?.key === "settings" ? <SettingsView info={info} />
                : <Planned label={cur?.label ?? ""} />}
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
            <CommandItem value="ganti tema gelap terang" onSelect={() => { toggleTheme(); setPal(false); }}><Moon />{L("Change theme", "Ganti tema")}</CommandItem>
            <CommandItem value="keluar logout" onSelect={() => { setPal(false); logout(); }}><LogOut />{L("Sign out", "Keluar")}</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}

function Planned({ label }: { label: string }) {
  return (
    <Card>
      <CardHeader><CardTitle>{label}</CardTitle><CardDescription>{L("This form is next in the build order. Its tables and rules are in the design; the screen is not built yet.", "Form ini berikutnya dalam urutan pembuatan. Tabel dan aturannya sudah ada di desain; layarnya belum dibuat.")}</CardDescription></CardHeader>
    </Card>
  );
}

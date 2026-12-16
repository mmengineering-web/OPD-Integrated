// Browser test of the production Entry forms in local test mode (CDSM). Build first (npm run build), then: node tests/prod_e2e.mjs
import http from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { createRequire } from "node:module";
const require = createRequire("/opt/npm-tools/node_modules/");
const { chromium } = require("playwright");

const ROOT = "out";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain", ".ico": "image/x-icon" };
const server = http.createServer((q, r) => {
  let f = join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname));
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, "index.html");
  if (!existsSync(f)) { r.writeHead(404); return r.end("nf"); }
  r.writeHead(200, { "content-type": MIME[extname(f)] || "application/octet-stream" }); r.end(readFileSync(f));
});
await new Promise(res => server.listen(4174, res));
const B = "http://localhost:4174";
let fail = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fail++; };
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addInitScript(() => { if (!localStorage.getItem("opd_access")) localStorage.setItem("opd_access", JSON.stringify({ v: 1, at: Date.now(), email: "t@x.test", name: "Test User", ok: true, projects: {}, failures: [] })); });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", e => errs.push(e.message));
page.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
const seen = (t) => page.waitForFunction(t => [...document.querySelectorAll("main *")].some(e => e.children.length === 0 && e.tagName !== "OPTION" && e.textContent.includes(t)), t);
const save = () => page.locator("form button[type=submit]").first().click();
const settings = async (group, item) => { if (group) await page.getByRole("tab", { name: group }).click(); if (item) await page.getByRole("button", { name: item, exact: true }).click(); };

await page.goto(B + "/production/entry/?site=CDSM");
await page.waitForSelector("#local-strip");
ok(true, "entry page opens in local test mode for CDSM");
ok(/CDSM/.test(await page.textContent("#site-chip, #site-switch")), "site chip shows CDSM");

// ---- settings: contractor, foreman, location, units, shift times
await page.locator('[data-t="settings"]').first().click();
await seen("Add ·");
await page.fill("input[name=code]", "K1"); await page.fill("input[name=label]", "Kontraktor Satu"); await save();
await seen("K1");
ok(true, "contractor K1 added");
await page.fill("input[name=code]", "AA"); await page.fill("input[name=label]", "Alpha"); await save(); await seen("Alpha"); await page.waitForTimeout(500);
await page.getByRole("tab", { name: "Foremen", exact: true }).click(); await page.waitForTimeout(600);
await page.fill("input[name=full_name]", "Budi"); await page.selectOption("select[name=contractor_code]", "K1"); await save();
await seen("Budi");
await page.getByRole("tab", { name: "Locations", exact: true }).click(); await page.waitForTimeout(600);
await page.fill("input[name=location_code]", "BLK-1"); await page.fill("input[name=name]", "Block 1"); await page.selectOption("select[name=kind]", "pit"); await save();
await seen("BLK-1");
await page.getByRole("tab", { name: "Truck types", exact: true }).click(); await page.waitForTimeout(600);
await page.fill("input[name=code]", "HD"); await page.fill("input[name=label]", "HD 8x4"); await save(); await seen("HD 8x4"); await page.waitForTimeout(600);
await page.getByRole("tab", { name: "Units", exact: true }).click(); await page.waitForTimeout(600);
for (const [code, grp] of [["DT-01", "DT"], ["DT-02", "DT"]]) {
  await page.fill("input[name=asset_code]", code); await page.selectOption("select[name=asset_group]", grp);
  await page.selectOption("select[name=truck_type]", "HD"); await page.selectOption("select[name=contractor_code]", "K1"); await save();
  await seen(code); await page.waitForTimeout(600);
}
ok(true, "foreman, location and two units added");
await page.getByRole("tab", { name: "Others", exact: true }).click(); await page.getByRole("tab", { name: "Rules", exact: true }).click();
const times = page.locator("input[type=time]"); await times.first().fill("06:00");
await page.locator("input[type=number][step='0.25']").first().fill("12");
await page.getByRole("button", { name: "Save", exact: true }).click();

// ---- F01 unit shift
await page.locator('[data-t="unit"]').first().click();
await page.waitForSelector("#f-unit");
await page.selectOption("select[name=shift_code]", "DAY");
{ const co = (await page.locator("select[name=contractor_code] option").allTextContents()).slice(1); ok(co.length === 2 && co[0].startsWith("Alpha") && co[1].startsWith("Kontraktor"), "dropdowns are alphabetical: " + co.join(" | ")); }
await page.selectOption("select[name=contractor_code]", "K1");
await page.selectOption("select[name=foreman_id]", { label: "Budi" });
await page.selectOption("select[name=asset_code]", "DT-01");
ok((await page.inputValue("input[name=start]")) === "06:00" && (await page.inputValue("input[name=end]")) === "18:00", "shift times come from the site rules (06:00 to 18:00)");
await page.fill("input[name=hm_start]", "100"); await page.fill("input[name=hm_end]", "109.5");
await page.click("#b-save");
await page.waitForSelector("#f-time");
ok(true, "saving a new unit shift opens its time log");

// ---- F02 time log: E 9 h, D 3 h  => PA 100, MA 100, UA 75, EU 75
await page.waitForFunction(() => document.querySelector("input[name=from]")?.value === "06:00").catch(() => {});
{ const v = await page.inputValue("input[name=from]"); ok(v === "06:00", "first activity starts at shift start (got " + v + ")"); }
await page.fill("input[name=to]", "15:00"); await page.selectOption("select[name=activity_code]", "HAUL"); await page.click("#b-save");
await page.waitForFunction(() => document.querySelector("input[name=from]")?.value === "15:00");
ok(true, "next activity starts where the last one ended");
await page.fill("input[name=to]", "18:00"); await page.selectOption("select[name=activity_code]", "D-RAIN"); await page.click("#b-save");
await page.waitForFunction(() => /75\.0%/.test(document.querySelector("#kpi")?.textContent || ""));
const kpi = await page.textContent("#kpi");
ok(/PA100\.0%/.test(kpi) && /UA75\.0%/.test(kpi) && /EU75\.0%/.test(kpi), `KPI strip: ${kpi.replace(/\s+/g, " ")}`);
ok(/text-danger/.test(await page.locator("#kpi > div", { hasText: "UA" }).first().innerHTML()) && !/text-danger/.test(await page.locator("#kpi > div", { hasText: "PA" }).first().innerHTML()), "UA 75% is red (target 80); PA 100% is not");
ok(/Shift time is covered/.test(await page.textContent("main")), "coverage message: shift time is covered");

await page.reload(); await page.waitForTimeout(2500); await page.waitForSelector("#f-time");
ok(true, "reload stays on the Time log tab");
// overlap is refused
await page.fill("input[name=from]", "10:00"); await page.fill("input[name=to]", "11:00"); await page.selectOption("select[name=activity_code]", "HAUL"); await page.click("#b-save");
await page.waitForSelector("#msgs");
ok(/overlaps/.test(await page.textContent("#msgs")), "an overlapping activity is refused");
// breakdown needs a note
await page.fill("input[name=from]", "10:00"); await page.fill("input[name=to]", "11:00"); await page.selectOption("select[name=activity_code]", "BD-UNS"); await page.click("#b-save");
ok(/what failed|breakdown note/i.test(await page.textContent("#msgs")), "breakdown without a note is refused");

// duplicate unit shift is refused
await page.locator('[data-t="unit"]').first().click(); await page.waitForSelector("#f-unit");
await page.selectOption("select[name=shift_code]", "DAY"); await page.selectOption("select[name=contractor_code]", "K1");
await page.selectOption("select[name=foreman_id]", { label: "Budi" }); await page.selectOption("select[name=asset_code]", "DT-01"); await page.click("#b-save");
await page.waitForSelector("#msgs");
ok(/already has a record/.test(await page.textContent("#msgs")), "second record for the same unit, date and shift is refused");

// language switch to Indonesian
await page.click("#b-lang"); await page.waitForLoadState("load"); await page.waitForSelector("#local-strip");
ok(/Mode uji lokal/.test(await page.textContent("#local-strip")), "language switch: the page turns Indonesian");

ok(errs.filter(e => !/favicon|service-worker|sw\.js/i.test(e)).length === 0, `no page errors ${errs.slice(0, 3).join(" | ")}`);
await browser.close(); server.close();
console.log(fail ? `${fail} FAILED` : "prod_e2e: all passed"); process.exit(fail ? 1 : 0);

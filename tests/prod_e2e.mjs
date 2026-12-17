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
await page.fill("input[name=location_code]", "STK-1"); await page.fill("input[name=name]", "Stockpile 1"); await page.selectOption("select[name=kind]", "stockpile"); await save(); await seen("STK-1"); await page.waitForTimeout(500);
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

// truck factor HD x limonite = 20 per trip
await page.getByRole("tab", { name: "Others", exact: true }).click(); await page.getByRole("tab", { name: "Truck factors", exact: true }).click(); await page.waitForTimeout(600);
await page.selectOption("select[name=truck_type]", "HD"); await page.selectOption("select[name=material_code]", "limonite"); await page.fill("input[name=factor]", "20");
await page.fill("input[name=valid_from]", new Date().toLocaleDateString("sv")); await save(); await seen("limonite"); await page.waitForTimeout(500);

// ---- F01 unit shift
await page.locator('[data-t="unit"]').first().click();
await page.waitForSelector("#f-unit");
await page.selectOption("select[name=shift_code]", "DAY");
{ const co = (await page.locator("select[name=contractor_code] option").allTextContents()).slice(1); ok(co.length === 2 && co[0].startsWith("Alpha") && co[1].startsWith("Kontraktor"), "dropdowns are alphabetical: " + co.join(" | ")); }
await page.selectOption("select[name=contractor_code]", "K1");
await page.selectOption("select[name=foreman_id]", { label: "Budi" });
await page.selectOption("select[name=asset_code]", "DT-01");
ok((await page.inputValue("input[name=start]")) === "06:00" && (await page.inputValue("input[name=end]")) === "18:00", "shift times come from the site rules (06:00 to 18:00)");
await page.fill("input[name=hm_start]", "100"); await page.fill("input[name=hm_end]", "125");
await page.click("#b-save"); await page.waitForTimeout(300);
ok(/more than 24 hours/.test(await page.textContent("#msgs")), "hour meter run over 24 h is refused");
await page.fill("input[name=hm_end]", "113");
ok(/longer than the 12 h shift/.test(await page.textContent("#hm-warn")), "hour meter run longer than the shift shows a warning before saving");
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

// ---- F03 trips (one row per trip)
await page.locator('[data-t="trips"]').first().click(); await page.waitForSelector("#f-trip");
await page.waitForTimeout(500);
{ const v = await page.locator("select[name=truck_shift_id] option").evaluateAll(o => o.map(x => [x.value, x.textContent])); ok(v.length === 2 && /DT-01/.test(v[1][1]), "truck list has the DT-01 shift of today"); await page.selectOption("select[name=truck_shift_id]", v[1][0]); }
await page.selectOption("select[name=source_location]", "BLK-1"); await page.selectOption("select[name=dest_location]", "STK-1");
await page.selectOption("select[name=material_code]", "overburden"); await page.click("#b-save");
await page.waitForSelector("#msgs");
ok(/No truck factor/.test(await page.textContent("#msgs")), "a material without a truck factor is refused with a clear message");
await page.selectOption("select[name=material_code]", "limonite"); await page.click("#b-save");
ok(await page.locator("select[name=grade_class]").evaluate(e => !e.validity.valid), "ore without a grade class is refused (field is required)");
await page.selectOption("select[name=grade_class]", "LGO");
ok(await page.locator("select[name=dest_location] option[value=BLK-1]").evaluate(e => e.disabled), "To list greys out the place chosen as From");
await page.selectOption("select[name=dest_location]", "STK-1");
await page.fill("input[name=time]", "10:00");
ok(/20/.test(await page.textContent("#trip-live")), "live strip shows the factor 20 and 20 t");
await page.click("#b-save");
await page.waitForSelector("#prod-day");
await page.waitForTimeout(400);
ok(/limonite/.test(await page.textContent("#prod-day")) && /20 t/.test(await page.textContent("#prod-day")), "production table: 1 trip of limonite = 20 t");
// the route stays for the next trip: just press Add trip again
await page.fill("input[name=time]", "10:15"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/40 t/.test(await page.textContent("#prod-day")), "second trip adds up to 40 t (route was kept)");
// outside the shift: saved, with a warning that stays on screen
await page.fill("input[name=time]", "23:00"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/outside the truck's shift/.test(await page.textContent("#msgs")), "trip outside the shift: saved with a visible warning");
ok(/Saved, but check this: The trip time is outside/.test(await page.textContent("#toasts")), "the save pop-up itself is a warning, not a plain Saved");
ok(/60 t/.test(await page.textContent("#prod-day")), "that trip still counted (60 t)");
// recalculation: raise the factor to 25 in Settings, then recalculate the old trips
await page.locator('[data-t="settings"]').first().click(); await page.waitForTimeout(600);
await page.locator("tbody tr", { hasText: "limonite" }).first().click(); await page.waitForTimeout(300);
await page.fill("input[name=factor]", "25"); await save(); await page.waitForTimeout(600);
await page.locator('[data-t="trips"]').first().click(); await page.waitForSelector("#b-recalc"); await page.waitForTimeout(400);
await page.click("#b-recalc"); await page.waitForTimeout(400);
await page.getByRole("button", { name: "Recalculate", exact: true }).last().click(); await page.waitForTimeout(800);
ok(/75 t/.test(await page.textContent("#prod-day")), "recalculation moves the 3 old trips to factor 25 (75 t)");
// a truck with no hauling time in its F02 log: saved with a warning
await page.locator('[data-t="unit"]').first().click(); await page.waitForSelector("#f-unit");
await page.selectOption("select[name=shift_code]", "DAY"); await page.selectOption("select[name=contractor_code]", "K1");
await page.selectOption("select[name=foreman_id]", { label: "Budi" }); await page.selectOption("select[name=asset_code]", "DT-02"); await page.click("#b-save");
await page.waitForSelector("#f-time");
await page.locator('[data-t="trips"]').first().click(); await page.waitForSelector("#f-trip"); await page.waitForTimeout(500);
{ const v = await page.locator("select[name=truck_shift_id] option").evaluateAll(o => o.map(x => [x.value, x.textContent])); const d2 = v.find(x => /DT-02/.test(x[1])); await page.selectOption("select[name=truck_shift_id]", d2[0]); }
await page.selectOption("select[name=source_location]", "BLK-1"); await page.selectOption("select[name=dest_location]", "STK-1"); await page.selectOption("select[name=material_code]", "limonite"); await page.selectOption("select[name=grade_class]", "LGO");
await page.fill("input[name=time]", "10:00"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/no hauling time/.test(await page.textContent("#msgs")), "truck with no hauling time in F02: saved with a visible warning");
ok(/Saved, but check this: This truck has no hauling time/.test(await page.textContent("#toasts")), "no-hauling warning also shows in the save pop-up");

// ---- F04 fuel: a tank in Settings, then dip, receipt, issue and a dip that disagrees with the book
await page.locator('[data-t="settings"]').first().click(); await page.waitForTimeout(600);
await page.getByRole("tab", { name: "Others", exact: true }).click(); await page.getByRole("tab", { name: "Fuel tanks", exact: true }).click(); await page.waitForTimeout(500);
await page.fill("input[name=tank_code]", "ft-1"); await page.fill("input[name=capacity_l]", "10000"); await save(); await seen("FT-1"); await page.waitForTimeout(500);
ok(true, "Settings: fuel tank FT-1 (10,000 L) added, code upper-cased");
await page.locator('[data-t="fuel"]').first().click(); await page.waitForSelector("#f-fuel"); await page.waitForTimeout(500);
await page.locator('[data-s="dip"]').click(); await page.selectOption("select[name=tank_code]", "FT-1");
await page.fill("input[name=time]", "06:00"); await page.fill("input[name=litres]", "5000"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/5,000 L/.test(await page.textContent("#tank-stock")), "first dip starts the tank book at 5,000 L");
await page.locator('[data-s="receipt"]').click(); await page.selectOption("select[name=tank_code]", "FT-1");
await page.fill("input[name=time]", "07:00"); await page.fill("input[name=litres]", "2000");
ok(/7,000 L/.test(await page.textContent("#fuel-live")), "receipt: live strip shows the book after it (7,000 L)");
await page.click("#b-save"); await page.waitForTimeout(500);
await page.locator('[data-s="issue"]').click();
{ const v = await page.locator("select[name=unit_shift_id] option").evaluateAll(o => o.map(x => [x.value, x.textContent])); await page.selectOption("select[name=unit_shift_id]", v.find(x => /DT-01/.test(x[1]))[0]); }
await page.selectOption("select[name=tank_code]", "FT-1"); await page.fill("input[name=time]", "09:00"); await page.fill("input[name=litres]", "20000"); await page.click("#b-save"); await page.waitForTimeout(300);
ok(/More than the tank holds/.test(await page.textContent("#msgs")), "an issue larger than the tank is refused");
await page.fill("input[name=litres]", "300");
ok(/300 L/.test(await page.textContent("#fuel-live")), "issue: live strip shows the unit's litres this shift");
await page.click("#b-save"); await page.waitForTimeout(500);
ok(/6,700 L/.test(await page.textContent("#tank-stock")), "tank book = 5,000 + 2,000 - 300 = 6,700 L");
ok(/limonite/.test(await page.textContent("#fuel-ratio")) && /L\/t/.test(await page.textContent("#fuel-ratio")), "fuel ratio table: DT-01 fuel goes to limonite, shown in L/t");
await page.locator('[data-s="dip"]').click(); await page.selectOption("select[name=tank_code]", "FT-1");
await page.fill("input[name=time]", "11:00"); await page.fill("input[name=litres]", "6400"); await page.click("#b-save"); await page.waitForTimeout(600);
ok(/Dip differs from the book/.test(await page.textContent("#msgs")) && /Saved, but check this/.test(await page.textContent("#toasts")), "dip 300 L under the book (over 2%): saved with an amber warning");
ok(/6,400 L/.test(await page.textContent("#tank-stock")), "the new dip restarts the book at 6,400 L");

// ---- F05 weather: DT-01 logged D-RAIN 15:00 to 18:00 in F02; the periods recorded here must cover it
await page.locator('[data-t="weather"]').first().click(); await page.waitForSelector("#f-weather"); await page.waitForTimeout(500);
ok(/DT-01/.test(await page.textContent("#weather-gaps")) && /3/.test(await page.textContent("#weather-gaps")), "F02 rain delay with no weather period is listed (DT-01, 3 h)");
await page.selectOption("select[name=shift_code]", "DAY"); await page.selectOption("select[name=location_code]", "BLK-1");
await page.fill("input[name=start]", "15:00"); await page.fill("input[name=end]", "17:00"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/2/.test(await page.textContent("#weather-day")) && /1/.test(await page.textContent("#weather-gaps")), "rain 15:00 to 17:00 at BLK-1: 2 h rain; DT-01 still has 1 h not covered");
await page.selectOption("select[name=location_code]", "BLK-1"); await page.fill("input[name=start]", "16:00"); await page.fill("input[name=end]", "18:00"); await page.click("#b-save"); await page.waitForTimeout(300);
ok(/overlaps another one/.test(await page.textContent("#msgs")), "an overlapping rain period at the same pit is refused");
await page.fill("input[name=start]", "17:00"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(await page.locator("#weather-gaps").count() === 0, "rain now covers 15:00 to 18:00: the F02 check list is gone");
await page.selectOption("select[name=kind]", "slippery"); await page.selectOption("select[name=location_code]", "BLK-1"); await page.fill("input[name=start]", "19:00"); await page.fill("input[name=end]", "20:00"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/outside the DAY shift/.test(await page.textContent("#msgs")) && /Saved, but check this/.test(await page.textContent("#toasts")), "a period outside the shift saves with an amber warning");
await page.locator('[data-s="gauge"]').click(); await page.selectOption("select[name=shift_code]", "DAY"); await page.selectOption("select[name=location_code]", "BLK-1");
await page.fill("input[name=start]", "18:00"); await page.fill("input[name=mm]", "12.5"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/12\.5 mm/.test(await page.textContent("#weather-mm")), "rain gauge reading 12.5 mm shows in the day total");

// language switch to Indonesian
await page.click("#b-lang"); await page.waitForLoadState("load"); await page.waitForSelector("#local-strip");
ok(/Mode uji lokal/.test(await page.textContent("#local-strip")), "language switch: the page turns Indonesian");

ok(errs.filter(e => !/favicon|service-worker|sw\.js/i.test(e)).length === 0, `no page errors ${errs.slice(0, 3).join(" | ")}`);
await browser.close(); server.close();
console.log(fail ? `${fail} FAILED` : "prod_e2e: all passed"); process.exit(fail ? 1 : 0);

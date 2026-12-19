// Browser test of the production Data Entry forms in local test mode (CDSM, offline). Build first with npm run build:prod-test
// (CDSM as a local test site; a normal build syncs CDSM with the server), then: node tests/prod_e2e.mjs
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
await page.waitForTimeout(300);
ok(await page.inputValue("input[name=hm_start]") === "109.5", "hour meter start comes from the unit's last reading (109.5)");
await page.selectOption("select[name=asset_code]", "DT-02"); await page.waitForTimeout(300);
ok(await page.inputValue("input[name=hm_start]") === "", "switching to a unit without readings clears the hour meter start");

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

// ---- F05 weather: rain and slippery come from F02 (DT-01 logged D-RAIN 15:00 to 18:00, no location); F05 only takes the rain gauge
await page.locator('[data-t="weather"]').first().click(); await page.waitForSelector("#f-weather"); await page.waitForTimeout(500);
{ const t = await page.textContent("#weather-day"); ok(/No location in F02/.test(t) && /3/.test(t), "weather this date comes from F02: 3 h rain, under 'No location in F02'"); }
ok(await page.locator("select[name=kind]").count() === 0, "no separate rain or slippery entry in F05");
await page.selectOption("select[name=shift_code]", "DAY"); await page.selectOption("select[name=location_code]", "BLK-1");
await page.fill("input[name=time]", "18:00"); await page.fill("input[name=mm]", "12.5"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/12\.5 mm/.test(await page.textContent("#weather-mm")) && !/check this/.test(await page.textContent("#msgs")), "rain gauge 12.5 mm saved, no warning (F02 has rain that date)");

// ---- F06 samples and lab
const msgs = () => page.textContent("#msgs");
await page.locator('[data-t="samples"]').first().click(); await page.waitForSelector("#f-sample"); await page.waitForTimeout(400);
await page.selectOption("select[name=shift_code]", "DAY"); await page.fill("input[name=sample_no]", "gc-001"); await page.selectOption("select[name=location_code]", "BLK-1");
await page.fill("input[name=increments]", "5"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/below the sampling plan/.test(await msgs()), "sample with 5 increments: saved with a warning (plan 10)");
ok(/GC-001/.test(await page.textContent("main")) && /1/.test(await page.textContent("#wa-tiles")), "sample number upper-cased; one sample waits for its assay");
await page.selectOption("select[name=shift_code]", "DAY"); await page.fill("input[name=sample_no]", "GC-001"); await page.selectOption("select[name=location_code]", "BLK-1"); await page.fill("input[name=increments]", "12");
await page.click("#b-save"); await page.waitForTimeout(300);
ok(/already used/.test(await msgs()), "a second sample with the same number is refused");
await page.locator('[data-s="assay"]').click(); await page.waitForSelector("#f-assay");
{ const v = await page.locator("select[name=sample_id] option").evaluateAll(o => o.map(x => [x.value, x.textContent])); await page.selectOption("select[name=sample_id]", v.find(x => /GC-001/.test(x[1]))[0]); }
await page.fill("input[name=ni_pct]", "140");
ok(await page.locator("input[name=ni_pct]").evaluate(e => !e.validity.valid), "a grade above 100 % is refused (field limit)");
await page.fill("input[name=ni_pct]", "4.5"); await page.fill("input[name=sio2_pct]", "40"); await page.fill("input[name=mgo_pct]", "20");
ok(/2/.test(await page.textContent("#f-assay")), "Si/MgO is calculated (40 / 20 = 2)");
await page.fill("input[name=moisture_pct]", "30"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/above 4%/.test(await msgs()), "Ni 4.5 %: saved with a warning");
ok(/Waiting assay\D*0/.test(await page.textContent("#wa-tiles")), "the sample no longer waits for an assay");

// ---- F07 stockpile survey
await page.locator('[data-t="stock"]').first().click(); await page.waitForSelector("#f-stock"); await page.waitForTimeout(400);
await page.selectOption("select[name=stockpile_code]", "STK-1"); await page.selectOption("select[name=grade_class]", "LGO"); await page.fill("input[name=survey_t]", "1");
ok(/ t/.test(await page.textContent("#stock-live")), "live strip shows the book of STK-1 LGO from the trips");
await page.click("#b-save"); await page.waitForTimeout(500);
ok(/differs from the book/.test(await msgs()), "survey far from the book: saved with a warning");
ok(/STK-1/.test(await page.textContent("#stock-state")), "book and survey table lists STK-1");
await page.selectOption("select[name=stockpile_code]", "STK-1"); await page.selectOption("select[name=grade_class]", "LGO"); await page.fill("input[name=survey_t]", "2"); await page.click("#b-save"); await page.waitForTimeout(300);
ok(/already has a survey on this date/.test(await msgs()), "a second survey of the same pile, class and date is refused");

// ---- F08 HSE and hazard
await page.locator('[data-t="hse"]').first().click(); await page.waitForSelector("#f-hse"); await page.waitForTimeout(400);
await page.selectOption("select[name=shift_code]", "DAY"); await page.fill("input[name=lost_time]", "1"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/HSE officer and KTT/.test(await msgs()), "a lost time injury above 0: saved with the report-now warning");
await page.selectOption("select[name=shift_code]", "DAY"); await page.click("#b-save"); await page.waitForTimeout(300);
ok(/already has HSE counts/.test(await msgs()), "a second count row for the same date and shift is refused");
await page.locator('[data-s="hazard"]').click(); await page.waitForSelector("#f-hazard");
await page.locator("#f-hazard").evaluate(f => f.noValidate = true);
await page.click("#b-save"); await page.waitForTimeout(300);
{ const m = await msgs(); ok(/Enter who owns/.test(m) && /due date/.test(m) && /corrective action/.test(m), "hazard without owner, due date and action is refused (P8)"); }
await page.selectOption("select[name=shift_code]", "DAY"); await page.selectOption("select[name=location_code]", "BLK-1"); await page.selectOption("select[name=category]", "ROAD");
await page.selectOption("select[name=risk_level]", "medium"); await page.fill("textarea[name=description]", "Soft road edge"); await page.fill("textarea[name=action]", "Add berm");
await page.fill("input[name=owner]", "Budi"); await page.fill("input[name=due_date]", new Date().toLocaleDateString("sv")); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/1 open/.test(await page.textContent("#hz-open")), "hazard saved: 1 open hazard");

// ---- F09 manpower and works
await page.locator('[data-t="manpower"]').first().click(); await page.waitForSelector("#f-manpower"); await page.waitForTimeout(400);
await page.selectOption("select[name=shift_code]", "DAY"); await page.selectOption("select[name=contractor_code]", "K1"); await page.selectOption("select[name=role_code]", "OPERATOR");
await page.fill("input[name=headcount]", "5"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/5/.test(await page.textContent("#mp-day")), "manpower: K1 total 5 for the date and shift");
await page.locator('[data-s="works"]').click(); await page.waitForSelector("#f-works");
const yday = new Date(Date.now() - 864e5).toLocaleDateString("sv");
await page.fill("input[name=work_date]", yday); await page.selectOption("select[name=location_code]", "BLK-1"); await page.fill("input[name=work_item]", "Haul road"); await page.selectOption("select[name=category]", "ROAD");
await page.fill("input[name=progress_pct]", "50"); await page.click("#b-save"); await page.waitForTimeout(500);
await page.fill("input[name=work_date]", new Date().toLocaleDateString("sv")); await page.selectOption("select[name=location_code]", "BLK-1"); await page.fill("input[name=work_item]", "haul road"); await page.selectOption("select[name=category]", "ROAD");
ok(/50%/.test(await page.textContent("#works-live")), "works: last progress (50 %) shows while typing");
await page.fill("input[name=progress_pct]", "140");
ok(await page.locator("input[name=progress_pct]").evaluate(e => !e.validity.valid), "progress above 100 % is refused (field limit)");
await page.fill("input[name=progress_pct]", "40"); await page.click("#b-save"); await page.waitForTimeout(500);
ok(/went down/.test(await msgs()), "progress lower than last time: saved with a warning");

// ---- F10 daily foreman report and submit
await page.locator('[data-t="report"]').first().click(); await page.waitForSelector("#rep-entries"); await page.waitForTimeout(600);
ok(/limonite/.test(await page.textContent("#rep-prod")), "report: production from the trips");
ok(/DT/.test(await page.textContent("#rep-avail")), "report: availability per unit group");
ok(/Rain/.test(await page.textContent("#rep-delays")), "report: delays from the time log");
ok(/HSE officer and KTT/.test(await page.textContent("#rep-hse-alert")), "report: the lost time injury is flagged");
const nDraft = Number((await page.textContent("#b-submit-day")).match(/\d+/)?.[0] ?? 0);
ok(nDraft > 0, `report: ${nDraft} drafts ready to submit`);
await page.click("#b-submit-day"); await page.getByRole("button", { name: "Submit", exact: true }).click(); await page.waitForTimeout(800);
ok(/entries submitted/.test(await page.textContent("#toasts")), "submit the day: drafts become submitted");
{ const t = await page.textContent("#b-submit-day"); ok(!/Submit \d/.test(t) || (await page.locator("#rep-held").count()) > 0, "no drafts left to submit (except held ones)"); }
await page.locator('[data-t="samples"]').first().click(); await page.locator('[data-s="sample"]').click(); await page.waitForSelector("#f-sample"); await page.waitForTimeout(400);
ok(/Submitted/.test(await page.textContent("main")), "the sample now shows as Submitted");

// ---- Data group: Data Records, Download RAW Data, Import Data (same groups as Exploration)
{ const heads = await page.locator("aside, nav").allTextContents(); ok(heads.some(t => /Input/.test(t) && /Data/.test(t)), "sidebar has the Input and Data groups"); }
ok(await page.locator('[data-t="report"]').count() > 0 && await page.locator('[data-t="records"]').count() > 0 && await page.locator('[data-t="raw"]').count() > 0 && await page.locator('[data-t="import"]').count() > 0, "Data group: Import Data, Report, Data Records, Download RAW Data");
ok(/local only/.test(await page.textContent("#sync-chip")), "chip says local only on a local test site");
await page.locator('[data-t="records"]').first().click(); await page.waitForSelector("#pr-counts"); await page.waitForTimeout(400);
{ const t = await page.textContent("#pr-counts"); ok(/F01 \d/.test(t) && /F06 2/.test(t) && /F09 3/.test(t), "Data Records counts every form: " + t); }
ok(/GC-001/.test(await page.textContent("main")) && /Waiting/.test(await page.textContent("main")), "Data Records lists the sample with its server state (Waiting)");
await page.locator('[data-t="raw"]').first().click(); await page.waitForSelector("#raw");
{ const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#raw-all")]); ok(/^production_CDSM_raw_.*\.xlsx$/.test(dl.suggestedFilename()), "Download RAW Data gives an .xlsx: " + dl.suggestedFilename()); }
await page.locator('[data-t="import"]').first().click(); await page.waitForSelector("#imp");
{ const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#imp-tpl")]); ok(/import_template_CDSM\.xlsx$/.test(dl.suggestedFilename()), "import template downloads"); }
{
  const { buildXlsx } = await import("../src/lib/core/xlsx-lite.js");
  const d0 = new Date().toLocaleDateString("sv");
  const buf = Buffer.from(buildXlsx([{ name: "Manpower", header: ["work_date", "shift_code", "contractor_code", "role_code", "headcount"], rows: [[d0, "DAY", "K1", "DRIVER", 3], [d0, "DAY", "K1", "HELPER", -1]] }]));
  await page.setInputFiles("#imp-file", { name: "mp.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: buf });
  await page.waitForSelector("#imp-res"); await page.waitForTimeout(300);
  ok(/headcount must be a number/.test(await page.textContent("#imp-bad")), "import: a bad row is refused with its reason");
  await page.click("#imp-run"); await page.waitForTimeout(600);
  ok(/1 rows imported/.test(await page.textContent("#toasts")), "import: the good row is saved as a draft");
  await page.locator('[data-t="records"]').first().click(); await page.waitForSelector("#pr-counts"); await page.waitForTimeout(400);
  ok(/F09 4/.test(await page.textContent("#pr-counts")), "the imported row shows in Data Records");
}

// language switch to Indonesian
await page.click("#b-lang"); await page.waitForLoadState("load"); await page.waitForSelector("#local-strip");
ok(/Mode uji lokal/.test(await page.textContent("#local-strip")), "language switch: the page turns Indonesian");

ok(errs.filter(e => !/favicon|service-worker|sw\.js/i.test(e)).length === 0, `no page errors ${errs.slice(0, 3).join(" | ")}`);
await browser.close(); server.close();
console.log(fail ? `${fail} FAILED` : "prod_e2e: all passed"); process.exit(fail ? 1 : 0);

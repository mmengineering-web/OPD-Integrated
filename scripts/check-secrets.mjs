// Scans the files git tracks (or is about to commit) for leaks. Run: node scripts/check-secrets.mjs
// Exits 1 when it finds something. It prints file and line only, never the matched value.
import { execSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";

const SELF = "scripts/check-secrets.mjs";
const SKIP = [/^package-lock\.json$/, /^public\/vendor\//, /^public\/etl\/wheels\//, /\.(png|jpe?g|gif|ico|woff2?|whl|zip)$/i];
const BAD_NAMES = [/(^|\/)\.env(\.|$)(?!example)/, /\.(pem|key|pfx|sqlite|ndjson|xlsx|xlsm|docx|mdl|str|dxf)$/i, /^expected_.*\.json$/];
const PATTERNS = [
  ["Supabase secret key", /sb_secret_[A-Za-z0-9_-]{10,}/],
  ["JWT (service or anon key)", /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/],
  ["Database URL with password", /postgres(?:ql)?:\/\/[^\s"'@:]+:[^\s"'@]+@/],
  ["Private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["GitHub token", /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ["Telegram bot token", /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}\b/],
  ["Google API key", /AIza[0-9A-Za-z_-]{30,}/],
  ["OneDrive or SharePoint link", /1drv\.ms\/|onedrive\.live\.com\/|[a-z0-9-]+\.sharepoint\.com\//i],
];

const staged = process.argv.includes("--staged");
const files = execSync(staged ? "git diff --cached --name-only --diff-filter=ACM" : "git ls-files", { encoding: "utf8" }).split("\n").filter(Boolean);
let bad = 0;
for (const f of files) {
  if (f === SELF || SKIP.some(r => r.test(f))) continue;
  if (BAD_NAMES.some(r => r.test(f))) { console.log(`FILE  ${f}  (should not be in git)`); bad++; continue; }
  let text;
  try { if (statSync(f).size > 2_000_000) continue; text = readFileSync(f, "utf8"); } catch { continue; }
  text.split("\n").forEach((line, i) => { for (const [name, re] of PATTERNS) if (re.test(line)) { console.log(`LEAK  ${f}:${i + 1}  ${name}`); bad++; } });
}
console.log(bad ? `\n${bad} problem(s). Fix before pushing.` : `OK: ${files.length} files checked, nothing found.`);
process.exit(bad ? 1 : 0);

/**
 * Purpose: the v5 pass's gallery (Sprint 36 lane s36b): `index.html` in the run folder, every screenshot of
 *          `shots.jsonl` grouped by journey, each screen with its path and its four takes (1440 and 390 px, light and
 *          dark), with each journey's result lines beside it. A local file, never committed, never published; it loads
 *          nothing but the images next to it.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 *
 * Usage: bun scripts/e2e-v5/gallery.ts <run folder>
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage: gallery.ts <run folder>");
const lines = <T>(file: string): T[] =>
  existsSync(join(dir, file))
    ? readFileSync(join(dir, file), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as T)
    : [];
type Shot = { mode: string; journey: string; name: string; url: string; files: string[] };
type Result = { mode: string; journey: string; step: string; verdict: string; note: string };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const shots = lines<Shot>("shots.jsonl");
const results = lines<Result>("results.jsonl");
const journeys = [...new Set([...shots.map((s) => s.journey), ...results.map((r) => r.journey)])];
const sections = journeys.map((j) => {
  const rows = results
    .filter((r) => r.journey === j)
    .map(
      (r) =>
        `<li class="${r.verdict}"><b>${r.verdict}</b> ${esc(r.step)}${r.note ? ` <i>${esc(r.note)}</i>` : ""}</li>`,
    );
  const screens = shots
    .filter((s) => s.journey === j)
    .map(
      (s) =>
        `<figure><figcaption>${esc(s.name)} <code>${esc(s.url)}</code></figcaption><div class="row">${s.files
          .map((f) => `<a href="${esc(f)}"><img loading="lazy" src="${esc(f)}" alt="${esc(f)}"></a>`)
          .join("")}</div></figure>`,
    );
  return `<section><h2>${esc(j)}</h2><ul>${rows.join("")}</ul>${screens.join("")}</section>`;
});
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>v5 pass gallery</title><style>
body{font:14px system-ui,sans-serif;margin:16px;background:#111;color:#eee}a{color:#9cf}
figure{margin:12px 0;border-top:1px solid #333;padding-top:8px}.row{display:flex;gap:8px;overflow-x:auto}
img{height:260px;border:1px solid #444;background:#fff}li.works b{color:#6c6}li.fails b{color:#f66}li.differs b{color:#fc6}
</style></head><body><h1>v5 pass: ${esc(dir)}</h1><p>${shots.length} screens, ${results.length} result lines</p>
${sections.join("\n")}</body></html>`;
writeFileSync(join(dir, "index.html"), html);
console.log(`gallery: ${join(dir, "index.html")} (${shots.length} screens in ${journeys.length} journeys)`);

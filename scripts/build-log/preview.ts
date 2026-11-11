// Purpose: the build-log skill's review step: draws a week's card exactly as the admin's Build log tab does (the same
//          card model and drawing code, in a browser), from the week's file in docs/business/build-log, before
//          anyone types it into the panel. Serves one page on loopback; the page draws the card, shows the caption
//          and sends the PNG back, which is written beside the week's file (week-01.json → week-01.png). The weeks
//          before it in the same folder feed the sparkline, as saved weeks do in the panel.
// Version: 0.1.0
// Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
//
// Usage:   bun run scripts/build-log/preview.ts docs/business/build-log/week-01.json [--port 4329]
//          then open http://127.0.0.1:4329 (the skill does it in the app's browser). Ctrl+C stops it.

import { readdirSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";

import { WeekInput } from "@/features/admin/build-log/schemas";

const ROOT = resolve(import.meta.dir, "../..");
const PUBLIC = join(ROOT, "app/public");
const FONTS =
  "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700&family=Inter:wght@400;500&display=swap";

const file = process.argv.slice(2).find((a) => a.endsWith(".json"));
if (!file) throw new Error("usage: bun run scripts/build-log/preview.ts <week-NN.json> [--port 4329]");
const at = process.argv.indexOf("--port");
const port = at > 0 ? Number(process.argv[at + 1]) : 4329;
const weekPath = resolve(file);
const pngPath = weekPath.replace(/\.json$/, ".png");

const read = async (path: string) => WeekInput.parse(await Bun.file(path).json());
const week = await read(weekPath);
const saved = (
  await Promise.all(
    readdirSync(dirname(weekPath))
      .filter((name) => /^week-\d+\.json$/.test(name))
      .map((name) => read(join(dirname(weekPath), name))),
  )
)
  .filter((w) => w.week < week.week)
  .sort((a, b) => a.week - b.week);

const bundle = await Bun.build({
  entrypoints: [join(import.meta.dir, "preview-page.ts")],
  target: "browser",
  define: { "process.env.NEXT_PUBLIC_BASE_PATH": '""' },
});
if (!bundle.success) throw new AggregateError(bundle.logs, "the card's page did not bundle");
const script = await bundle.outputs[0]!.text();

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Build log · week ${week.week}</title><link rel="stylesheet" href="${FONTS}">
<style>
  body { --font-barlow: 'Barlow Condensed'; --font-inter: 'Inter'; margin: 0; padding: 24px; background: #0b0f14;
    color: #a3acba; font: 14px Inter, sans-serif; display: flex; gap: 24px; flex-wrap: wrap; justify-content: center; }
  canvas { width: 540px; height: 675px; border: 1px solid #263041; border-radius: 8px; }
  pre { max-width: 480px; white-space: pre-wrap; border: 1px solid #263041; border-radius: 8px; padding: 12px; margin: 0; }
</style></head><body><canvas id="card"></canvas><pre id="caption"></pre>
<script type="module">${script}</script></body></html>`;

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/") return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
    if (url.pathname === "/data") return Response.json({ week, saved });
    if (url.pathname === "/save" && req.method === "POST") {
      await Bun.write(pngPath, await req.arrayBuffer());
      console.log(`card written: ${pngPath}`);
      return new Response("saved");
    }
    const asset = normalize(join(PUBLIC, url.pathname));
    if (/^\/(img|mascot)\//.test(url.pathname) && asset.startsWith(PUBLIC)) {
      const found = Bun.file(asset);
      if (await found.exists()) return new Response(found);
    }
    return new Response("not found", { status: 404 });
  },
});
console.log(`week ${week.week} card on http://127.0.0.1:${port} (${saved.length} earlier weeks)`);

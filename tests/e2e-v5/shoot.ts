/**
 * Purpose: the v5 pass's screenshots (Sprint 36 lane s36b): the page as it is now, at desktop (1440 px) and phone
 *          (390 px) width, in the site's light and dark themes (its `data-theme`, set in place, so an open sheet or a
 *          connected wallet stays as the journey left it), into `~/.cache/bt-qa/<run>/shots/<journey>/`, each listed in
 *          `shots.jsonl` for the gallery (gallery.ts). The page is put back at its width and theme afterwards.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { DIR, world } from "./kit";

const WIDTHS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;
const THEMES = ["light", "dark"] as const;

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

/**
 * Four screenshots of `page` now (two with `{ resize: false }`: an open sheet or a prepared act is not resized, since a
 * resize re-lays the page out and can drop what the journey prepared); returns their paths relative to the run folder.
 */
export async function shoot(
  page: Page,
  journey: string,
  name: string,
  o: { resize?: boolean } = {},
): Promise<string[]> {
  const folder = join("shots", world.mode, slug(journey));
  mkdirSync(join(DIR, folder), { recursive: true });
  const before = page.viewportSize() ?? { width: 1440, height: 900 };
  const theme = await page.evaluate(() => document.documentElement.getAttribute("data-theme") ?? "dark");
  const out: string[] = [];
  for (const w of o.resize === false ? WIDTHS.filter((x) => x.width === before.width).slice(0, 1) : WIDTHS) {
    if (o.resize !== false) await page.setViewportSize({ width: w.width, height: w.height });
    for (const t of THEMES) {
      await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), t);
      await page.waitForTimeout(250);
      const file = join(folder, `${slug(name)}-${w.name}-${t}.png`);
      await page.screenshot({ path: join(DIR, file), fullPage: true, timeout: 20_000 }).catch(async () => {
        await page.screenshot({ path: join(DIR, file), timeout: 20_000 });
      });
      out.push(file);
    }
  }
  if (o.resize !== false) await page.setViewportSize(before);
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
  const line = { mode: world.mode, journey, name, url: page.url().replace(/^https?:\/\/[^/]+/, ""), files: out };
  appendFileSync(join(DIR, "shots.jsonl"), `${JSON.stringify(line)}\n`);
  return out;
}

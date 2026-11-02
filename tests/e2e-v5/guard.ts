/**
 * Purpose: two checks every screen of the v5 pass gets (Sprint 36 lane s36b): no request off this machine (any URL but
 *          localhost and 127.0.0.1 is aborted before it leaves and written to `outside.jsonl`, so the report counts
 *          them), and the vocabulary (campaign, entry, baker, creator, pot, YES/NO: "market" or "bet" outside the brand's
 *          name is a finding, recorded with the screen), plus the page's own console errors.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import { appendFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "@playwright/test";

import { RELAY_URL } from "../../scripts/e2e-v5/ports";
import { DIR, record, world } from "./kit";

const LOCAL = new Set(["localhost", "127.0.0.1"]);

/** Aborts and records every request `page` makes off this machine (data: and blob: never reach the network). */
const guarded = new WeakSet<Page>();
export async function guard(page: Page, journey: string) {
  if (guarded.has(page)) return;
  guarded.add(page);
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (LOCAL.has(url.hostname)) return route.continue();
    appendFileSync(
      join(DIR, "outside.jsonl"),
      `${JSON.stringify({ mode: world.mode, journey, page: page.url(), host: url.host, path: url.pathname })}\n`,
    );
    return route.abort("blockedbyclient");
  });
  // WebSockets pass outside page.route: the same rule, a socket off this machine closed and counted.
  await page.routeWebSocket(/.*/, (ws) => {
    const url = new URL(ws.url());
    if (LOCAL.has(url.hostname)) return ws.connectToServer();
    appendFileSync(join(DIR, "outside.jsonl"), `${JSON.stringify({ mode: world.mode, journey, ws: url.host })}\n`);
    return ws.close();
  });
  // The relay's refusals (a JSON-RPC error from the relay's port): the method and the error, never the parameters.
  page.on("response", async (response) => {
    if (!response.url().startsWith(RELAY_URL)) return;
    const body = await response.text().catch(() => "");
    if (!body.includes('"error"')) return;
    const method = /"method":"(\w+)"/.exec(response.request().postData() ?? "")?.[1] ?? "?";
    const error = /"error":(\{[^}]*\})/.exec(body)?.[1] ?? body.slice(0, 160);
    appendFileSync(
      join(DIR, "relay-refusals.jsonl"),
      `${JSON.stringify({ mode: world.mode, journey, page: page.url(), method, error })}\n`,
    );
  });
  page.on("pageerror", (error) =>
    appendFileSync(
      join(DIR, "console.jsonl"),
      `${JSON.stringify({ mode: world.mode, journey, page: page.url(), error: error.message.slice(0, 300) })}\n`,
    ),
  );
}

/** The words the brand rules out, outside "Brot Markets" and the brot.markets domain. */
const BANNED = /\b(markets?|bets?|betting|bettors?|wagers?)\b/gi;

/** Records a `differs` line for each banned word the page shows now, with a few words around it. */
export async function vocabulary(page: Page, journey: string, screen: string) {
  const text = await page.evaluate(() => document.body.innerText);
  const cleaned = text.replace(/brot[\s.]markets/gi, "BROT");
  const hits = [...cleaned.matchAll(BANNED)].map((m) => cleaned.slice(Math.max(0, m.index! - 30), m.index! + 30));
  if (hits.length > 0)
    record(journey, `vocabulary on ${screen}`, "differs", `"market"/"bet" shown: ${hits.slice(0, 3).join(" | ")}`);
  return hits.length;
}

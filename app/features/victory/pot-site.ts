/**
 * Purpose: the site's own address as the pot's share card and link preview print it (Sprint 52's fix round, red team M6, privacy L3): from
 *          the build's configuration (`SITE_ORIGIN`, `https://brot.markets` by default), never from a request header, so a forged
 *          `X-Forwarded-Host` cannot put another address on a picture the edge keeps for a week. The campaigns' twin (./win-meta.ts `siteOf`)
 *          still reads the request and was NOT changed here: it is live code on `main`'s path, a separate decision. Server only.
 * Version: 0.2.0 (Sprint 53: a setting with a path is refused loudly; 0.1.0)
 * Sprint:  52 (lane qw, fix round); 53
 */
import { BASE_PATH } from "@/lib/base-path";

const DEFAULT_ORIGIN = "https://brot.markets";

let warned = false;
/** Says once, in the server's log, that the setting is not an origin (never the setting's text: it may hold a credential someone pasted). */
function warnOnce(): void {
  if (warned) return;
  warned = true;
  console.warn(
    "SITE_ORIGIN is not an origin (https or http, a host, no path): the default address is used on the share cards",
  );
}

/**
 * The configured origin's host and origin, with the site's base path (`BASE_PATH`, never taken from the setting); an unreadable setting,
 * or one that carries a path, a query or a fragment, falls back to the default and says so once in the server's log (Sprint 53, red team
 * L9d: a path used to be dropped silently, so `https://brot.markets/v5` printed `brot.markets`).
 */
export function potSiteOf(setting: string | undefined = process.env.SITE_ORIGIN): { host: string; origin: string } {
  let url = new URL(DEFAULT_ORIGIN);
  const text = setting?.trim() ?? "";
  if (text !== "") {
    try {
      const given = new URL(text);
      const origin = given.protocol === "https:" || given.protocol === "http:";
      const bare = (given.pathname === "/" || given.pathname === "") && given.search === "" && given.hash === "";
      if (origin && bare && given.username === "" && given.password === "") url = given;
      else warnOnce();
    } catch {
      warnOnce();
    }
  }
  return { host: `${url.host}${BASE_PATH}`, origin: `${url.protocol}//${url.host}${BASE_PATH}` };
}

/** For a test: say the warning again. */
export function forgetSiteWarning(): void {
  warned = false;
}

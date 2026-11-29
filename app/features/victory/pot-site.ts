/**
 * Purpose: the site's own address as the pot's share card and link preview print it (Sprint 52's fix round, red team M6, privacy L3): from
 *          the server's configuration (`SITE_ORIGIN`, read at each request), never from a request header, so a forged `X-Forwarded-Host`
 *          cannot put another address on a picture the edge keeps for a week. Since Sprint 53's fix round (D21) it FAILS CLOSED: with the
 *          setting unset or not an origin there is no site, so the card is a 404 and the preview names no image (the old default,
 *          `https://brot.markets`, is the landing page, which does not serve the card), and the server's log says so once, in a fixed
 *          sentence that never holds the setting's text. The campaigns' twin (./win-meta.ts `siteOf`) still reads the request and was NOT
 *          changed here: it is live code on `main`'s path, a separate decision. Server only.
 * Version: 0.3.0 (Sprint 53 fix round: unset or bad fails closed; 0.2.0 a setting with a path is refused loudly; 0.1.0)
 * Sprint:  52 (lane qw, fix round); 53
 */
import { BASE_PATH } from "@/lib/base-path";

/** The two fixed log sentences (never a value): the setting is missing, or it is not an origin. */
export const SITE_ORIGIN_UNSET =
  "SITE_ORIGIN is not set: the pot share cards and their link previews are off until it is";
export const SITE_ORIGIN_BAD =
  "SITE_ORIGIN is not an origin (https or http, a host, no path): the pot share cards and their link previews are off";

const said = new Set<string>();
/** Says once per process, in the server's log, what is wrong with the setting. */
function sayOnce(line: string): null {
  if (!said.has(line)) {
    said.add(line);
    console.warn(line);
  }
  return null;
}

/**
 * The configured origin's host and origin, with the site's base path (`BASE_PATH`, never taken from the setting); `null` (and one line in
 * the log) when the setting is unset, empty, unreadable, or carries a path, a query, a fragment or a login.
 */
export function potSiteOf(
  setting: string | undefined = process.env.SITE_ORIGIN,
): { host: string; origin: string } | null {
  const text = setting?.trim() ?? "";
  if (text === "") return sayOnce(SITE_ORIGIN_UNSET);
  try {
    const url = new URL(text);
    const origin = url.protocol === "https:" || url.protocol === "http:";
    const bare = (url.pathname === "/" || url.pathname === "") && url.search === "" && url.hash === "";
    if (!origin || !bare || url.username !== "" || url.password !== "") return sayOnce(SITE_ORIGIN_BAD);
    return { host: `${url.host}${BASE_PATH}`, origin: `${url.protocol}//${url.host}${BASE_PATH}` };
  } catch {
    return sayOnce(SITE_ORIGIN_BAD);
  }
}

/** For a test: say the lines again. */
export function forgetSiteWarning(): void {
  said.clear();
}

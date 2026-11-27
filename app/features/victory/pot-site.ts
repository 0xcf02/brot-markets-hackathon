/**
 * Purpose: the site's own address as the pot's share card and link preview print it (Sprint 52's fix round, red team M6, privacy L3): from
 *          the build's configuration (`SITE_ORIGIN`, `https://brot.markets` by default), never from a request header, so a forged
 *          `X-Forwarded-Host` cannot put another address on a picture the edge keeps for a week. The campaigns' twin (./win-meta.ts `siteOf`)
 *          still reads the request and was NOT changed here: it is live code on `main`'s path, a separate decision. Server only.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import { BASE_PATH } from "@/lib/base-path";

const DEFAULT_ORIGIN = "https://brot.markets";

/** The configured origin's host and origin, with the site's base path; an unreadable setting falls back to the default. */
export function potSiteOf(setting: string | undefined = process.env.SITE_ORIGIN): { host: string; origin: string } {
  let url: URL;
  try {
    url = new URL(setting && setting.trim() !== "" ? setting.trim() : DEFAULT_ORIGIN);
    if (url.protocol !== "https:" && url.protocol !== "http:") url = new URL(DEFAULT_ORIGIN);
  } catch {
    url = new URL(DEFAULT_ORIGIN);
  }
  return { host: `${url.host}${BASE_PATH}`, origin: `${url.protocol}//${url.host}${BASE_PATH}` };
}

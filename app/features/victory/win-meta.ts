/**
 * Purpose: the link preview of a shared win (2026-11-16, the founder: the X post carries the campaign's link and the
 *          win's picture shows by itself). When the campaign page's link names a win (`?w=` and `?s=`, share-link.ts)
 *          and the read API confirms it is a win of this campaign, the page declares the card the server draws
 *          (`/c/<id>/win/<key>/<flags>.png`) as its Open Graph and X large-card image, with the multiple in the title.
 *          Anything else (no win named, not this campaign's, the API down) gives `null`, and the page keeps its usual
 *          preview. Also the site's own host as a request names it, for the picture's address and the card's footer.
 *          Server only.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import type { Metadata } from "next";
import { headers } from "next/headers";

import { BASE_PATH } from "@/lib/base-path";
import { closedQuestionOf } from "./closed-question";
import { multipleOf } from "./model";
import { readSharedWin } from "./shared-win-api";
import { cardPathOf, isShareKey, readFlags } from "./share-link";

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
const HOST = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

/** The site's host and scheme as the request reached it (Cloudflare's forwarded host first); brot.markets otherwise. */
export function siteOf(h: Headers): { host: string; origin: string } {
  const named = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0]!.trim();
  const host = HOST.test(named) ? named : "brot.markets";
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host);
  const scheme = h.get("x-forwarded-proto")?.split(",")[0]?.trim() === "http" || local ? "http" : "https";
  return { host: `${host}${BASE_PATH}`, origin: `${scheme}://${host}${BASE_PATH}` };
}

export async function winMetadata(
  id: string,
  query: Record<string, string | string[] | undefined>,
): Promise<Metadata | null> {
  const [key, flags] = [one(query.w), one(query.s)];
  if (!isShareKey(key) || !flags || !readFlags(flags)) return null;
  const shared = await readSharedWin(key).catch(() => null);
  if (!shared || shared.item.id !== id) return null;
  const { origin } = siteOf(await headers());
  const image = `${origin}${cardPathOf(id, key, flags)}`;
  const title = `Called it: ${multipleOf(shared.win)} on Brot Markets`;
  const description = `${closedQuestionOf(shared.item)} Settled by the chain, not by an opinion.`;
  return {
    title,
    description,
    openGraph: { title, description, images: [{ url: image, width: 1200, height: 630, alt: title }], type: "website" },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

/**
 * Purpose: the link preview of a shared pot win (Sprint 52, the twin of ./win-meta.ts): when a pot page's link names a win (`?w=` and
 *          `?s=`, ./share-link.ts) and the read API confirms it is a win of this pot, the page declares the card the server draws
 *          (`/p/<pot>/win/<key>/<flags>.png`) as its Open Graph and X large-card image, with the multiple in the title. Anything else
 *          (no win named, not this pot's, a house demonstration, the API down) gives `null`, and the page keeps its usual preview. The
 *          link names a settlement and a pot, public chain data, and no wallet. Server only.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import type { Metadata } from "next";
import { headers } from "next/headers";

import { multipleOf } from "./model";
import { potWinScreen } from "./pot-win-view";
import { readSharedPotWin } from "./shared-pot-win-api";
import { isShareKey, potCardPathOf, readFlags } from "./share-link";
import { siteOf } from "./win-meta";

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export async function potWinMetadata(
  pot: string,
  query: Record<string, string | string[] | undefined>,
): Promise<Metadata | null> {
  const [key, flags] = [one(query.w), one(query.s)];
  if (!isShareKey(key) || !flags || !readFlags(flags)) return null;
  const shared = await readSharedPotWin(key).catch(() => null);
  if (!shared || shared.pot.pot !== pot) return null;
  const { origin } = siteOf(await headers());
  const image = `${origin}${potCardPathOf(pot, key, flags)}`;
  const screen = potWinScreen(shared.win, shared.pot, []);
  const title = `Called it: ${multipleOf(screen.win)} on Brot Markets`;
  const description = `${shared.win.question} Settled by the chain, not by an opinion.`;
  return {
    title,
    description,
    openGraph: { title, description, images: [{ url: image, width: 1200, height: 630, alt: title }], type: "website" },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

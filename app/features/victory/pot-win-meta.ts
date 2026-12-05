/**
 * Purpose: the link preview of a shared pot win (Sprint 52, the twin of ./win-meta.ts): when a pot page's link names a win (`?w=` and
 *          `?s=`, ./share-link.ts) and the read API confirms it is a win of this pot, the page declares the card the server draws
 *          (`/p/<pot>/win/<key>/<flags>.png`) as its Open Graph and X large-card image, with the multiple in the title. Anything else
 *          (no win named, not this pot's, a house demonstration, the API down) gives `null`, and the page keeps its usual preview. The
 *          link names a settlement and a pot, public chain data, and no wallet. Server only.
 * Version: 0.2.0 (Sprint 53 fix round: no image without SITE_ORIGIN; 0.1.1 the metadata type declared here, not imported from next)
 * Sprint:  52 (lane qw)
 */
import { multipleOf } from "./model";
import { gatedPotWin, type CardGateDeps } from "./pot-card-gate";
import { potSiteOf } from "./pot-site";
import { potWinScreen } from "./pot-win-view";
import { isShareKey, potCardPathOf, readFlags } from "./share-link";

/**
 * The preview's metadata in the shape Next's `Metadata` takes, declared here instead of imported: a root test imports this file, and a
 * type import from `next` would pull Next's and @types/node 20's typings into the root typecheck (the campaigns' twin stays out of it too).
 */
export type PotWinMetadata = {
  title: string;
  description: string;
  openGraph: {
    title: string;
    description: string;
    images: { url: string; width: number; height: number; alt: string }[];
    type: "website";
  };
  twitter: { card: "summary_large_image"; title: string; description: string; images: string[] };
};

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export async function potWinMetadata(
  pot: string,
  query: Record<string, string | string[] | undefined>,
  deps: CardGateDeps = {},
): Promise<PotWinMetadata | null> {
  const [key, flags] = [one(query.w), one(query.s)];
  if (!isShareKey(key) || !flags || !readFlags(flags)) return null;
  // The same gate as the card (./pot-card-gate.ts): nothing is asked of the read API before the config says a pot format is on.
  const shared = await gatedPotWin(key, pot, deps).catch(() => null);
  if (!shared) return null;
  const site = potSiteOf();
  // No configured address, no preview image (Sprint 53, D21): the page keeps its usual preview.
  if (!site) return null;
  const image = `${site.origin}${potCardPathOf(pot, key, flags)}`;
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

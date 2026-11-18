/**
 * Purpose: one campaign by its id, the client-drawn u64 (TP §3.4.1): the campaign page and its entry panel (Sprint 11).
 *          The server only passes the route's id and the link's prefill (`?side=yes|no`, `?amount=<lamports>`; TP §3.6
 *          "Links": a link prefills the panel and never signs); the page reads the chain in the browser. Since Sprint
 *          12 it also passes the team's void notes, read here on the server from content/void-log/; since Sprint 13,
 *          whether the team unlisted this campaign after a report (content/unlisted.json, C-10), shown only when the
 *          entry's opening time is this campaign's. Either file failing to read never takes the page down. A campaign
 *          with an event theme (event-theme.ts, by id) gets the event's frame and its own link preview. Since 2026-11-12
 *          a link may name a closed campaign of the id (`?opening=<n>`, as a closed card links it): the route then shows
 *          that campaign's history (campaign-route.tsx). Since 2026-11-16 a link that names a shared win (`?w=&s=`)
 *          gets that win's card as its link preview (features/victory/win-meta.ts); the page itself is unchanged. Since
 *          2026-11-17 the unlisting is found by the id's number, as the page reads the chain ("007" is campaign 7).
 * Version: 0.7.1 (the unlisting by number; 0.7.0, the shared win's preview; 0.6.0, the closed campaigns)
 * Sprint:  11 (site: campaign page and entry); 12; 13; the IslandDAO theme (2026-11-10); the closed campaigns' history; the Victory Screen's link preview (2026-11-16)
 */
import type { Metadata } from "next";

import { CampaignRoute } from "@/features/campaign-page/campaign-route";
import { EventIsland } from "@/features/campaign-page/event-island";
import { eventThemeOf } from "@/features/campaign-page/event-theme";
import { openingParam } from "@/features/campaign-page/closed-pick";
import type { VoidNote } from "@/features/campaign-page/void-note";
import type { Prefill } from "@/features/entry/entry-panel";
import { loadVoidLog } from "@/features/record/load-void-log";
import { loadUnlisted } from "@/features/report/unlisted";
import { winMetadata } from "@/features/victory/win-meta";

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

function readOr<T>(what: string, fallback: T, read: () => T): T {
  try {
    return read();
  } catch (error) {
    console.error(`campaign page: ${what} could not be read (${error instanceof Error ? error.name : "Error"})`);
    return fallback;
  }
}

/** The prefill a link may carry: a side, and an amount in lamports from 1 up to 1,000,000 SOL; anything else is dropped. */
function prefillOf(query: Record<string, string | string[] | undefined>): Prefill {
  const side = one(query.side);
  const amount = one(query.amount);
  const lamports =
    amount && /^\d{1,15}$/.test(amount) && amount !== "0".repeat(amount.length) ? BigInt(amount) : undefined;
  return { side: side === "yes" || side === "no" ? side : undefined, amount: lamports };
}

/** A shared win's picture when the link names one (win-meta.ts); else a themed campaign's; else the site's own. */
export async function generateMetadata(props: PageProps<"/c/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const win = await winMetadata(id, await props.searchParams);
  if (win) return win;
  const theme = eventThemeOf(id);
  if (!theme) return {};
  const { title, description, image, width, height } = theme.share;
  const images = [{ url: image, width, height, alt: title }];
  return {
    title: `${title} · Brot Markets`,
    description,
    openGraph: { title, description, images, type: "website" },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function Page(props: PageProps<"/c/[id]">) {
  const { id } = await props.params;
  const query = await props.searchParams;
  // The team's void notes, read on the server from content/void-log/; the page shows one only when its hash is the
  // one the chain stored for this campaign.
  // Read on every request (the route is dynamic). A file that cannot be read never takes the page down: the page goes
  // on without the notes or the unlisting, and the error is logged. The static pages fail the build on the same files.
  const notes: VoidNote[] = readOr("the void log", [], () =>
    loadVoidLog().records.flatMap((r) =>
      r.kind === "void"
        ? [{ file: r.file, campaign: r.campaign, reason: r.reason, text: r.text, sha256: r.sha256 }]
        : [],
    ),
  );
  // By the id's number, so "/c/007" finds campaign 7's unlisting too (and shows no Share either, 2026-11-17).
  const key = /^\d{1,20}$/.test(id) ? BigInt(id).toString() : id;
  const unlisted = readOr("the unlisted list", null, () => loadUnlisted().find((u) => u.id === key) ?? null);
  const theme = eventThemeOf(id);
  const opening = openingParam(query.opening);
  const page = (
    <CampaignRoute idParam={id} opening={opening} prefill={prefillOf(query)} notes={notes} unlisted={unlisted} />
  );
  return <section className="py-2">{theme ? <EventIsland theme={theme}>{page}</EventIsland> : page}</section>;
}

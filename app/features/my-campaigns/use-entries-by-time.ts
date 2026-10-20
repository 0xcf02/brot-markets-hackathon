/**
 * Purpose: what the indexer knows of the campaigns a wallet opened, for "My campaigns": from each campaign's public
 *          activity (`/api/v1/campaigns/:address/activity`, through the read API), page after page from the newest (500
 *          items a page, at most 20 pages a campaign), six campaigns at a time: every entry with its block time and
 *          baker; what reached this wallet (its 1%, a creator's settlement; a returned prize and opening fee, an
 *          opener's), as the ledger's moves; and when each campaign opened and closed. It sends no wallet, only the
 *          campaigns' addresses, as anyone browsing them does; the wallet only filters the settlements here. A campaign
 *          the indexer does not know yet (404) adds nothing and is counted apart; any other failure leaves the periods
 *          without it ("unavailable") and the rest of the page as it is. Read again only when a campaign or a pot changes.
 * Version: 0.2.0 (the settlements and the moments, six campaigns at a time; 0.1.1, each entry's baker; 0.1.0)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { useEffect, useState } from "react";

import { api, ApiError, type ActivityPage } from "@/lib/api-client";
import type { Row } from "@/features/my-entries/model";
import type { Move } from "./ledger";
import type { Timed } from "./periods";

const PAGE = 500;
const PAGES = 20;
const AT_ONCE = 6;

export type Indexed = {
  entries: Timed[];
  /** The SOL entered into each campaign the indexer knows; a campaign it does not know is not a key. */
  byCampaign: ReadonlyMap<string, bigint>;
  /** What the indexer saw reach this wallet: its 1% and any returned prize and opening fee. */
  moves: Move[];
  openedAt: ReadonlyMap<string, bigint>;
  closedAt: ReadonlyMap<string, bigint>;
  unknown: number;
};

export type EntriesByTime = { status: "loading" } | { status: "unavailable" } | ({ status: "ready" } & Indexed);

type ActivityReader = {
  getCampaignActivity(address: string, query: { limit?: number; before?: string }): Promise<ActivityPage>;
};

type One = { entries: Timed[]; moves: Move[]; opened: bigint | null; closed: bigint | null };

/** One campaign's activity on the indexer, read for `wallet`; `null` when the indexer does not know the campaign. */
export async function activityOf(campaign: string, wallet: string, client: ActivityReader = api): Promise<One | null> {
  const one: One = { entries: [], moves: [], opened: null, closed: null };
  let before: string | undefined;
  for (let n = 0; n < PAGES; n++) {
    let page: ActivityPage;
    try {
      page = await client.getCampaignActivity(campaign, { limit: PAGE, before });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
    for (const item of page.items) {
      const at = item.block_time === null ? null : BigInt(item.block_time);
      if (item.type === "entry") one.entries.push({ at, lamports: BigInt(item.amount), baker: item.baker });
      else if (item.type === "settlement" && item.recipient === wallet && item.role !== "baker" && item.paid !== "0")
        one.moves.push({ at, kind: item.role === "creator" ? "share" : "prize", lamports: BigInt(item.paid) });
      else if (item.type === "event" && item.name === "CampaignOpened") one.opened = at;
      else if (item.type === "event" && item.name === "CampaignClosed") one.closed = at;
    }
    if (!page.next_before) break;
    before = page.next_before;
  }
  return one;
}

/** The activity of every campaign in `campaigns`, six at a time; `unknown` counts those the indexer lacks. */
export async function activitiesOf(campaigns: readonly string[], wallet: string, client: ActivityReader = api) {
  const entries: Timed[] = [];
  const moves: Move[] = [];
  const [byCampaign, openedAt, closedAt] = [
    new Map<string, bigint>(),
    new Map<string, bigint>(),
    new Map<string, bigint>(),
  ];
  let unknown = 0;
  let next = 0;
  const worker = async () => {
    while (next < campaigns.length) {
      const campaign = campaigns[next++];
      const one = await activityOf(campaign, wallet, client);
      if (one === null) {
        unknown += 1;
        continue;
      }
      entries.push(...one.entries);
      moves.push(...one.moves);
      byCampaign.set(
        campaign,
        one.entries.reduce((sum, e) => sum + e.lamports, 0n),
      );
      if (one.opened !== null) openedAt.set(campaign, one.opened);
      if (one.closed !== null) closedAt.set(campaign, one.closed);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, campaigns.length) }, worker));
  return { entries, moves, byCampaign, openedAt, closedAt, unknown } satisfies Indexed;
}

export function useEntriesByTime(rows: readonly Row[], wallet: string | null): EntriesByTime {
  // The wallet's campaigns and their pots: a new entry changes a pot, and only then is the indexer asked again.
  const key = rows
    .filter((r) => r.isCreator)
    .map((r) => `${r.campaign}:${r.pot ? r.pot.yes + r.pot.no : "closed"}`)
    .join(",");
  const [state, setState] = useState<{ key: string; value: EntriesByTime } | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const campaigns = key ? key.split(",").map((part) => part.split(":")[0]) : [];
    activitiesOf(campaigns, wallet)
      .then((read) => live && setState({ key, value: { status: "ready", ...read } }))
      .catch(() => live && setState({ key, value: { status: "unavailable" } }));
    return () => {
      live = false;
    };
  }, [key, wallet]);
  return state?.key === key ? state.value : { status: "loading" };
}

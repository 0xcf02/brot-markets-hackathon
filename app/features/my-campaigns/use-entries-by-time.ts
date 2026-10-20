/**
 * Purpose: the entries into the campaigns a wallet opened, each with its block time and baker, for "My campaigns":
 *          from the indexer's activity of each campaign (`/api/v1/campaigns/:address/activity`, through the read API),
 *          page after page from the newest (500 items a page, at most 20 pages a campaign). It sends no wallet, only
 *          the campaigns' addresses, as anyone browsing those campaigns does. A campaign the indexer does not know yet
 *          (404) adds nothing and is counted apart; any other failure leaves the periods without entries
 *          ("unavailable") and the rest of the page as it is. Read again only when a campaign or a pot changes.
 * Version: 0.1.1 (each entry's baker, for the chart's bakers; 0.1.0, the periods)
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { useEffect, useState } from "react";

import { api, ApiError, type ActivityPage } from "@/lib/api-client";
import type { Row } from "@/features/my-entries/model";
import type { Timed } from "./periods";

const PAGE = 500;
const PAGES = 20;

export type EntriesByTime =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; entries: Timed[]; byCampaign: ReadonlyMap<string, bigint>; unknown: number };

type ActivityReader = {
  getCampaignActivity(address: string, query: { limit?: number; before?: string }): Promise<ActivityPage>;
};

/** Every entry of one campaign on the indexer, with its block time; `null` when the indexer does not know it. */
export async function entriesOf(campaign: string, client: ActivityReader = api): Promise<Timed[] | null> {
  const entries: Timed[] = [];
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
      if (item.type !== "entry") continue;
      const at = item.block_time === null ? null : BigInt(item.block_time);
      entries.push({ at, lamports: BigInt(item.amount), baker: item.baker });
    }
    if (!page.next_before) break;
    before = page.next_before;
  }
  return entries;
}

/** The entries of each campaign in `campaigns`, summed by campaign; `unknown` counts those the indexer lacks. */
export async function entriesByTime(campaigns: readonly string[], client: ActivityReader = api) {
  const entries: Timed[] = [];
  const byCampaign = new Map<string, bigint>();
  let unknown = 0;
  for (const campaign of campaigns) {
    const found = await entriesOf(campaign, client);
    if (found === null) {
      unknown += 1;
      continue;
    }
    entries.push(...found);
    byCampaign.set(
      campaign,
      found.reduce((sum, e) => sum + e.lamports, 0n),
    );
  }
  return { entries, byCampaign, unknown };
}

export function useEntriesByTime(rows: readonly Row[]): EntriesByTime {
  // The wallet's campaigns and their pots: a new entry changes a pot, and only then is the indexer asked again.
  const key = rows
    .filter((r) => r.isCreator)
    .map((r) => `${r.campaign}:${r.pot ? r.pot.yes + r.pot.no : "closed"}`)
    .join(",");
  const [state, setState] = useState<{ key: string; value: EntriesByTime } | null>(null);
  useEffect(() => {
    let live = true;
    const campaigns = key ? key.split(",").map((part) => part.split(":")[0]) : [];
    entriesByTime(campaigns)
      .then((read) => live && setState({ key, value: { status: "ready", ...read } }))
      .catch(() => live && setState({ key, value: { status: "unavailable" } }));
    return () => {
      live = false;
    };
  }, [key]);
  return state?.key === key ? state.value : { status: "loading" };
}

/**
 * Purpose: a closed campaign's history for the campaign page (2026-11-12): every closed opening of the id's address,
 *          from the indexer through the read API, so the page can show what the chain no longer holds. The address is
 *          the id's (`campaignAddress`), and an address can carry more than one campaign over time, so the result is
 *          one opening picked from all of them (closed-pick.ts): the one the link names (`?opening=`), else the one
 *          closed last, with the others for the page to list. A read that fails is `error`, never `none`, so the
 *          page does not say "nothing here" about a campaign it could not look up.
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry); 12; the closed campaigns' history
 */
import { useEffect, useState } from "react";
import { campaignAddress } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { listClosedCampaigns } from "@/lib/closed-api";
import { pickClosed } from "./closed-pick";

export type ClosedState =
  | { status: "loading" }
  /** No closed campaign at this id (or none with that opening). */
  | { status: "none" }
  | { status: "error" }
  /** `all` is every closed opening of the address, newest close first; `item` is the one to show. */
  | { status: "found"; item: ClosedCampaign; all: readonly ClosedCampaign[] };

/** Reads the closed history of `id`'s address while `enabled`; `none` when it is off or the id is not a campaign id. */
export function useClosedCampaign(id: bigint | null, opening: number | null, enabled = true): ClosedState {
  const [state, setState] = useState<ClosedState>({ status: "loading" });
  useEffect(() => {
    if (!enabled || id === null) return;
    let live = true;
    campaignAddress(id)
      .then((address) => listClosedCampaigns({ campaign: address, limit: 100 }))
      .then(({ items }) => {
        const item = pickClosed(items, opening);
        if (live) setState(item ? { status: "found", item, all: items } : { status: "none" });
      })
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [id, opening, enabled]);
  return !enabled || id === null ? { status: "none" } : state;
}

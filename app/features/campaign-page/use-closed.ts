/**
 * Purpose: a closed campaign's history for the campaign page (2026-11-12): every closed opening of the id's address,
 *          from the indexer through the read API, so the page can show what the chain no longer holds. The address is
 *          the id's (`campaignAddress`), and an address can carry more than one campaign over time, so the result is
 *          one opening picked from all of them (closed-pick.ts): the one the link names (`?opening=`), else the one
 *          closed last, with the others for the page to list. A read that fails is `error`, never `none`, so the
 *          page does not say "nothing here" about a campaign it could not look up. A campaign the team unlisted is
 *          never returned (2026-11-13): the state is `hidden`, and the page says nothing about it.
 * Version: 0.2.0
 * Sprint:  11 (site: campaign page and entry); 12; the closed campaigns' history
 */
import { useEffect, useState } from "react";
import { campaignAddress } from "@brot/sdk/read";

import { listClosedCampaigns } from "@/lib/closed-api";
import { settleClosed, type Settled } from "./closed-pick";

export type ClosedState =
  | { status: "loading" }
  | { status: "error" }
  /** `none`: no closed campaign at this id (or none with that opening); `hidden`: the team unlisted it. */
  | Settled;

/**
 * Reads the closed history of `id`'s address while `enabled`; `none` when it is off or the id is not a campaign id.
 * `hiddenOpensAt` is the opening time the team unlisted for this id, if any: that campaign is never returned.
 */
export function useClosedCampaign(
  id: bigint | null,
  opening: number | null,
  enabled = true,
  hiddenOpensAt: string | null = null,
): ClosedState {
  const [state, setState] = useState<ClosedState>({ status: "loading" });
  useEffect(() => {
    if (!enabled || id === null) return;
    let live = true;
    campaignAddress(id)
      .then((address) => listClosedCampaigns({ campaign: address, limit: 100 }))
      .then(({ items }) => {
        if (live) setState(settleClosed(items, opening, hiddenOpensAt));
      })
      .catch(() => live && setState({ status: "error" }));
    return () => {
      live = false;
    };
  }, [id, opening, enabled, hiddenOpensAt]);
  return !enabled || id === null ? { status: "none" } : state;
}

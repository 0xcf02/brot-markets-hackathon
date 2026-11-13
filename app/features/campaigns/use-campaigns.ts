/**
 * Purpose: the campaign list's data (Sprint 10): every campaign the read API lists, read in pages, with each card's values
 *          computed from the chain time the API reports, and each graduation card's curve named (curve-names.tsx). A
 *          failed read is a named error, never an empty list that looks like "no campaigns". Since 2026-11-12 the closed
 *          campaigns (the indexer's route through the read API) are read beside them, into `closed`: they never change
 *          `cards`, and a failed read of them leaves the live list whole and says so (`closedFailed`).
 * Version: 0.2.0 (the closed campaigns; 0.1.1, the curves named)
 * Sprint:  10 (site: campaign list); the sixth kind's site; the closed campaigns' history
 */
import { useEffect, useMemo, useState } from "react";

import { api, type Campaign } from "@/lib/api-client";
import { loadAllClosed } from "@/lib/closed-api";
import { closedCards } from "./closed";
import { useNamedCards } from "./curve-names";
import { toCard, type Card } from "./model";

const NO_CARDS: Card[] = [];

export type Loaded =
  | { status: "loading" }
  | {
      status: "ready";
      cards: Card[];
      /** The closed campaigns (paid and voided), newest close first; none while their read failed. */
      closed: Card[];
      closedFailed: boolean;
      asOfSlot: string;
      chainTime: bigint;
    }
  | { status: "error"; error: string };

const PAGE = 100;

export async function loadAll(): Promise<{ campaigns: Campaign[]; asOfSlot: string; chainTime: bigint }> {
  const first = await api.listCampaigns({ limit: PAGE, offset: 0 });
  const campaigns = [...first.campaigns];
  for (let offset = campaigns.length; offset < first.total; offset += PAGE) {
    const page = await api.listCampaigns({ limit: PAGE, offset });
    campaigns.push(...page.campaigns);
  }
  return { campaigns, asOfSlot: first.as_of_slot, chainTime: BigInt(first.chain_time) };
}

export function useCampaigns(): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  useEffect(() => {
    let live = true;
    // The closed campaigns are read beside the live ones; their failure is theirs alone (`closedFailed`).
    Promise.all([loadAll(), loadAllClosed().catch(() => null)])
      .then(([{ campaigns, asOfSlot, chainTime }, history]) => {
        if (!live) return;
        const cards = campaigns.map((c) => toCard(c, chainTime));
        const closed = history ? closedCards(history.items, chainTime, cards) : NO_CARDS;
        setLoaded({ status: "ready", cards, closed, closedFailed: history === null, asOfSlot, chainTime });
      })
      .catch((error: unknown) => {
        if (live) setLoaded({ status: "error", error: error instanceof Error ? error.name : "error" });
      });
    return () => {
      live = false;
    };
  }, []);
  // One naming pass over both lists (a graduation card is titled by its token), then split again by `opening`.
  const everyone = useMemo(
    () => (loaded.status === "ready" ? [...loaded.cards, ...loaded.closed] : NO_CARDS),
    [loaded],
  );
  const named = useNamedCards(everyone);
  return useMemo(
    () =>
      loaded.status === "ready"
        ? {
            ...loaded,
            cards: named.filter((c) => c.opening === undefined),
            closed: named.filter((c) => c.opening !== undefined),
          }
        : loaded,
    [loaded, named],
  );
}

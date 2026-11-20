/**
 * Purpose: what a Loaf opening costs right now, for the home page's top line (the approved prototype's
 *          `.home-open`): the creation box's own reads (open-campaign/reads.ts) and quote (quote.ts) at Pyth's SOL/USD
 *          price minus its confidence band, again every 30 s; or why there is no quote (paused, no fresh price). With
 *          it, the config's terms the page's words state (Sprint 34): each offered tier's price, prize share and creator
 *          share, Brot's fee and the one-sided fee, so no copy writes a rate of its own. A hidden tab asks nothing; it
 *          reads again when it comes back into view (2026-11-18: the one devnet key on Helius's Free plan).
 * Version: 0.2.1 (2026-11-18: no reads while hidden; 0.2.0, Sprint 34: the config's terms; 0.1.0, the quote)
 * Sprint:  10 (campaign list), in the UI overhaul; 19 (the quote); 34
 */
"use client";

import { useEffect, useState } from "react";
import { OperatingLevel, Tier, type GlobalConfig, type OpeningQuote } from "@brot/sdk/read";

import { rpc } from "@/lib/rpc";
import { quoteNow } from "@/features/open-campaign/quote";
import { readWorld } from "@/features/open-campaign/reads";

/** The config's terms as the copy states them: the tiers in slot order (Loaf first), and the two fees. */
export type OpeningTerms = {
  tiers: { priceUsd: bigint; prizeBps: number; creatorShareBps: number }[];
  feeBps: number;
  oneSidedFeeBps: number;
};

export type OpeningNow =
  | { status: "loading" }
  | { status: "paused"; terms: OpeningTerms }
  | { status: "stale"; terms: OpeningTerms }
  | { status: "ready"; quote: OpeningQuote; terms: OpeningTerms };

const EVERY_MS = 30_000;

/** The tiers the config offers (`tiers[0..count]`) and its fees, as read. */
export const termsOf = (config: GlobalConfig): OpeningTerms => ({
  tiers: config.tiers.tiers.slice(0, config.tiers.count).map((t) => ({
    priceUsd: BigInt(t.priceUsd),
    prizeBps: t.prizeBps,
    creatorShareBps: t.creatorShareBps,
  })),
  feeBps: config.params.feeBps,
  oneSidedFeeBps: config.params.oneSidedFeeBps,
});

/** The terms once the config is read; `null` while loading. */
export const termsNow = (now: OpeningNow): OpeningTerms | null => (now.status === "loading" ? null : now.terms);

export function useOpeningNow(): OpeningNow {
  const [now, setNow] = useState<OpeningNow>({ status: "loading" });
  useEffect(() => {
    let live = true;
    const load = async () => {
      const world = await readWorld(rpc);
      if (!live || !world.config) return;
      const terms = termsOf(world.config);
      if (world.config.operatingLevel === OperatingLevel.EntriesHalted) return setNow({ status: "paused", terms });
      const q = quoteNow({ config: world.config, tier: Tier.Loaf, solUsd: world.solUsd, clock: world.clock });
      setNow(q.ok ? { status: "ready", quote: q.quote, terms } : { status: "stale", terms });
    };
    void load().catch(() => undefined); // the line keeps what it last said
    const tick = () => {
      if (!document.hidden) void load().catch(() => undefined);
    };
    const timer = setInterval(tick, EVERY_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}

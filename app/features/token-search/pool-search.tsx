/**
 * Purpose: finding a campaign's token by its ticker (Sprint 43 §6 and §7.4), above the account's slot in "Details":
 *          the live list built from the chain (use-live-list.ts), searched in the browser with the prototype's
 *          combobox, on three tabs (All, Most active, New), the tokens that cannot be opened apart with why. A pool
 *          average takes the token's deepest openable pool (or the pasted one); a burn (0.2.0) the token's mint, from
 *          the same tokens the box's first search offered it (whether a burn should also offer those under the pool's
 *          floor is the founders' call). The slot then reads and checks the account live, as a pasted address. While
 *          the list loads or if it fails, the paste alone.
 * Version: 0.2.0 (the burn's mint, when "What" lost its own token search, Ronaldo, 2026-11-13; 0.1.0, the pool)
 * Sprint:  43 (finding a token by its ticker); outside the roadmap, 2026-11-13
 */
"use client";

import { useMemo } from "react";

import { LIVE } from "./copy";
import { liveTokens } from "./live";
import type { TabId } from "./tabs";
import { TokenSearch } from "./token-search";
import { useLiveList } from "./use-live-list";

const LIVE_TABS: readonly TabId[] = ["all", "trending", "new"];

/** `pool`: the token's pool (a pool average); `mint`: the token's mint (a burn). */
export type Fill = "pool" | "mint";

export function PoolSearch({ fill = "pool", onPick }: { fill?: Fill; onPick: (account: string) => void }) {
  const state = useLiveList();
  const list = state.status === "ready" ? state.list : null;
  const tokens = useMemo(() => (list ? liveTokens(list) : []), [list]);
  const words = fill === "mint" ? { ...LIVE, help: LIVE.helpMint } : LIVE;
  if (state.status === "loading") return <p className="help">{LIVE.loading}</p>;
  if (!list) return <p className="help">{fill === "mint" ? LIVE.failedMint : LIVE.failed}</p>;
  return (
    <div className="space-y-1.5" data-token-search="live">
      {list.kindOpen || fill === "mint" ? null : <p className="help">{LIVE.closed}</p>}
      <TokenSearch
        tokens={tokens}
        feeds={[]}
        now={list.builtAt}
        tabIds={LIVE_TABS}
        words={words}
        onPickPool={(pool, token) => onPick(fill === "mint" ? token.mint : pool)}
      />
      <p className="help">{LIVE.built(state.status === "ready" ? state.minutes : 0)}</p>
    </div>
  );
}

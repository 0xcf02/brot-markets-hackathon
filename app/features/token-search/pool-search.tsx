/**
 * Purpose: finding the token of a pool-average campaign by its ticker (Sprint 43 §6 and §7.4), above the pool's slot
 *          in the opening box: the live list built from the chain (use-live-list.ts), searched in the browser with the
 *          prototype's combobox, on three tabs (All, Most active, New); a pick fills the slot with the token's deepest
 *          openable pool (or the pasted one), and the slot then reads and checks it live as a pasted address. Tokens
 *          that cannot be opened show apart with why. While the list loads or if it fails, the paste alone.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker)
 */
"use client";

import { useMemo } from "react";

import { LIVE } from "./copy";
import { liveTokens } from "./live";
import type { TabId } from "./tabs";
import { TokenSearch } from "./token-search";
import { useLiveList } from "./use-live-list";

const LIVE_TABS: readonly TabId[] = ["all", "trending", "new"];

export function PoolSearch({ onPick }: { onPick: (pool: string) => void }) {
  const state = useLiveList();
  const list = state.status === "ready" ? state.list : null;
  const tokens = useMemo(() => (list ? liveTokens(list) : []), [list]);
  if (state.status === "loading") return <p className="help">{LIVE.loading}</p>;
  if (!list) return <p className="help">{LIVE.failed}</p>;
  return (
    <div className="space-y-1.5" data-token-search="live">
      {list.kindOpen ? null : <p className="help">{LIVE.closed}</p>}
      <TokenSearch
        tokens={tokens}
        feeds={[]}
        now={list.builtAt}
        tabIds={LIVE_TABS}
        words={LIVE}
        onPickPool={(pool) => onPick(pool)}
      />
      <p className="help">{LIVE.built(state.status === "ready" ? state.minutes : 0)}</p>
    </div>
  );
}

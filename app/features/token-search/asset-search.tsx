/**
 * Purpose: the opening box's first search (the prototype's token slot, /prototype/token-search, put at the top of
 *          "What" at the founder's word, 2026-11-12): the Pyth prices the box has read and the live token list in one
 *          combobox, on the prototype's tabs (All, Most active, New, and the example tags; a tab with nothing to pick
 *          is left out). A pick fills the box with the asset's first question at once (a price campaign on the feed,
 *          a pool average on the token's pool) and shows the other question it can be asked (asset-ask.tsx). While
 *          the list loads or if it fails, the prices alone. What is typed stays in the browser.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker), outside the plan: the founder's "todas as perguntas" (2026-11-12)
 */
"use client";

import { useMemo, useState } from "react";

import { AssetAsk } from "./asset-ask";
import { pickOf, questionsOf, type AssetPick, type Picked } from "./asset-pick";
import { ASSET, LIVE } from "./copy";
import { feedsFrom } from "./feeds";
import { liveTokens } from "./live";
import { TAB_IDS, tabCount } from "./tabs";
import { TokenSearch } from "./token-search";
import { useLiveList } from "./use-live-list";

type FeedLike = { hex: string; symbol: string; price?: number | null };

export function AssetSearch(props: { feeds: readonly FeedLike[]; kind: string; onPick: (pick: AssetPick) => void }) {
  const state = useLiveList();
  const list = state.status === "ready" ? state.list : null;
  const tokens = useMemo(() => (list ? liveTokens(list) : []), [list]);
  const feeds = useMemo(() => feedsFrom(props.feeds), [props.feeds]);
  // "New" counts from the list's own build, as the pool-average slot does.
  const now = list?.builtAt ?? 0;
  const tabIds = useMemo(
    () => TAB_IDS.filter((t) => t === "all" || tabCount([...feeds, ...tokens], t, now) > 0),
    [feeds, tokens, now],
  );
  const [picked, setPicked] = useState<Picked | null>(null);
  const choose = (p: Picked) => (setPicked(p), props.onPick(pickOf(p, questionsOf(p)[0])));
  if (picked) {
    // The feed's price follows the box's reads after the pick.
    const shown = "feed" in picked ? { feed: feeds.find((f) => f.id === picked.feed.id) ?? picked.feed } : picked;
    return (
      <AssetAsk
        picked={shown}
        kind={props.kind}
        onQuestion={(q) => props.onPick(pickOf(picked, q))}
        onChange={() => setPicked(null)}
      />
    );
  }
  return (
    <div className="space-y-1.5" data-asset-search={state.status}>
      <TokenSearch
        tokens={tokens}
        feeds={feeds}
        now={now}
        tabIds={tabIds}
        words={{ ...ASSET, help: state.status === "ready" ? `${ASSET.help} ${LIVE.built(state.minutes)}` : ASSET.help }}
        compact
        onPickPool={(pool, token) => choose({ token, pool })}
        onPickFeed={(feed) => choose({ feed })}
      />
      {/* The redesign (2026-11-12): only a list still loading, or one that failed, is said under the box. */}
      {state.status === "ready" ? null : (
        <p className="help">{state.status === "loading" ? ASSET.loading : ASSET.failed}</p>
      )}
    </div>
  );
}

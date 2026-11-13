/**
 * Purpose: a Pyth feed once picked in the token search (prototype): the pair, that the campaign is a price campaign
 *          read from Pyth (the existing kind, not a pool average), the feed's id, and, on the Perps tab, that a
 *          perpetual is read through its asset's price. "Change" goes back to the search.
 * Version: 0.1.0 (prototype)
 * Sprint:  43 (finding a token by its ticker), prototype
 */
"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { TokenIcon } from "@/features/tokens/token-icon";
import { FEED, PICKED, TABS } from "./copy";
import type { Feed } from "./model";

export function FeedPicked({ feed, perp, onChange }: { feed: Feed; perp: boolean; onChange: () => void }) {
  return (
    <div className="ts-picked">
      <div className="ts-picked-h">
        <span className="op-label">{FEED.title}</span>
        <Button variant="quiet" small onClick={onChange}>
          {PICKED.change}
        </Button>
      </div>
      <span className="token-label ts-picked-label">
        <TokenIcon feed mint="" ticker={feed.ticker} />
        <b className="token-label-name">{feed.pair}</b>
      </span>
      <small className="ts-picked-name">{FEED.kind}</small>
      <p className="help">
        {FEED.id} <code className="ts-o-mint">{`${feed.id.slice(0, 8)}…${feed.id.slice(-8)}`}</code>. {FEED.why}
      </p>
      {perp ? <Notice tone="info">{TABS.perp.note}</Notice> : null}
    </div>
  );
}

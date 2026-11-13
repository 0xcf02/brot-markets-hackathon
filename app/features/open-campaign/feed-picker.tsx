/**
 * Purpose: the asset slot of a price campaign (TP §3.4.10 row 4): the Pyth feeds on the program's compiled list, each
 *          read live from its sponsored account. Since the founder's /open redesign (2026-11-12) a tile per feed, its
 *          logo (our own file, features/tokens/feed-icons.ts; the letter disc without one), its base ticker and its
 *          price now; its state (fresh, or why it cannot back a campaign) in the tile's title and, for one that cannot,
 *          under the price. The first ten that can back a campaign show, the best-known first (FIRST, an order of
 *          ours, not a ranking read from anywhere); "All" shows the rest, those that cannot last. The picked feed
 *          always shows.
 * Version: 0.2.1 (the feeds' logos; 0.2.0, the redesign's tiles; 0.1.0, Sprint 19)
 * Sprint:  19 (site: open a campaign); outside the roadmap, 2026-11-12
 */
"use client";

import { useId, useState } from "react";

import { cx } from "@/components/ui/cx";
import { TokenIcon } from "@/features/tokens/token-icon";
import { SHORT } from "./copy-short";
import type { FeedOption } from "./preview";

/** The best-known feeds first, as the founder's mock-up of 2026-11-12 orders them; the others by name. */
const FIRST = ["SOL", "BTC", "ETH", "BONK", "WIF", "JUP", "FARTCOIN", "PUMP", "JITOSOL", "PYTH"];
const TOP = 10;

const base = (symbol: string) => symbol.split("/")[0];
const rank = (f: FeedOption) => {
  const i = FIRST.indexOf(base(f.symbol));
  return i < 0 ? FIRST.length : i;
};

function Tile({ f, picked, name, onPick }: { f: FeedOption; picked: boolean; name: string; onPick: () => void }) {
  const ticker = base(f.symbol);
  return (
    <label className={cx("op2-asset", picked && "on", !f.usable && "bad")} title={`${f.symbol} · ${f.tag}`}>
      <input type="radio" name={name} className="sr-only" checked={picked} onChange={onPick} />
      <TokenIcon feed mint="" ticker={ticker} />
      <span className="op2-asset-t">
        <b>{ticker}</b>
        <small className="tabular-nums">{f.usable ? (f.price?.replace(/^US\$/, "$") ?? "–") : f.tag}</small>
      </span>
    </label>
  );
}

export function FeedPicker({
  feeds,
  picked,
  onPick,
}: {
  feeds: FeedOption[];
  picked: string | null;
  onPick: (hex: string) => void;
}) {
  const name = useId();
  const [all, setAll] = useState(false);
  const sorted = [...feeds].sort(
    (a, b) => Number(b.usable) - Number(a.usable) || rank(a) - rank(b) || a.symbol.localeCompare(b.symbol),
  );
  const top = sorted.filter((f) => f.usable).slice(0, TOP);
  const shown = all ? sorted : sorted.filter((f) => top.includes(f) || f.hex === picked);
  return (
    <>
      <div className="op2-assets">
        {shown.map((f) => (
          <Tile key={f.hex} f={f} picked={picked === f.hex} name={name} onPick={() => onPick(f.hex)} />
        ))}
      </div>
      {sorted.length > top.length ? (
        <button type="button" className="op2-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? SHORT.fewerFeeds : SHORT.allFeeds(sorted.length)}
        </button>
      ) : null}
    </>
  );
}

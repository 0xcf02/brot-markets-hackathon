/**
 * Purpose: a price campaign slide's "Latest entries" (2026-11-13, the founder's design "2a"): the four newest entries
 *          the indexer recorded (`/api/v1/campaigns/:address/activity`, through the read API), each its side as a
 *          YES or NO chip, its wallet in short, its amount in the campaign's currency and how long ago, with a link
 *          to every baker on the campaign page. Read again when the campaign's count of entries changes. When the
 *          indexer cannot answer, the box is left out rather than shown empty; a campaign without entries says so.
 * Version: 0.3.0 (the chips back, at Ronaldo's word, after 0.2.0 tried the side by colour alone; 0.1.0, the box)
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";

import type { Card } from "@/features/campaigns/model";
import { relative } from "@/features/campaigns/when";
import { short } from "@/features/usdc/money";
import { api, type ActivityItem } from "@/lib/api-client";
import { LIVE } from "./copy";

type Entry = Extract<ActivityItem, { type: "entry" }>;
const SHOWN = 4;
const PAGE = 40;
const shortKey = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

export function HomeEntries({ card, now }: { card: Card; now: bigint }) {
  const id = useId();
  const key = `${card.address}:${card.entries}`;
  const [state, setState] = useState<{ key: string; list: Entry[] | null } | null>(null);
  useEffect(() => {
    let live = true;
    api
      .getCampaignActivity(card.address, { limit: PAGE })
      .then((page) => {
        const entries = page.items.filter((i): i is Entry => i.type === "entry");
        if (live) setState({ key, list: entries.slice(-SHOWN).reverse() });
      })
      .catch(() => live && setState({ key, list: null }));
    return () => {
      live = false;
    };
  }, [card.address, key]);
  const list = state?.key === key ? state.list : undefined;
  if (list === null) return null;
  return (
    <section className="hl-entries" aria-labelledby={id} aria-busy={list === undefined || undefined}>
      <div className="hl-entries-head">
        <span id={id}>
          <i aria-hidden="true" />
          {LIVE.latest}
        </span>
        <Link href={`/c/${card.id}`}>{LIVE.all(card.entries)}</Link>
      </div>
      {list === undefined ? (
        <div className="hl-entry skel" aria-hidden="true" />
      ) : list.length === 0 ? (
        <p className="hl-none">{LIVE.none}</p>
      ) : (
        list.map((e) => (
          <div key={e.seq} className="hl-entry">
            <span className={`hl-side ${e.side}`}>{e.side.toUpperCase()}</span>
            <span className="mono" title={e.baker}>
              {shortKey(e.baker)}
            </span>
            <b className="hl-amt">{short(BigInt(e.amount), card.money)}</b>
            <span className="hl-ago">{e.block_time === null ? "" : relative(BigInt(e.block_time), now)}</span>
          </div>
        ))
      )}
    </section>
  );
}

/**
 * Purpose: a campaign's picture at the head of its one-line row (Ronaldo, 2026-11-13: "always the icon of the token or
 *          project of the question"): a price campaign's asset by our own logo files (feed-icons.ts: BTC, SOL…), a
 *          graduation's or a pool average's token and a burn's mint by the icon service (icon-url.ts). The kind tile
 *          stays under it until the picture loads, and stays alone when there is none (a stake pool, a validator, a
 *          lock, the check-ins) or the service has none: a missing icon is the normal case, never an error. The
 *          picture is decorative (`alt=""`): the row's words say what the campaign reads.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import { useState } from "react";

import { cx } from "@/components/ui/cx";
import { feedIconUrl } from "@/features/tokens/feed-icons";
import { tokenIconUrl } from "@/features/tokens/icon-url";
import { KindTileOf } from "./card-parts";
import type { Card } from "./model";
import { kindName } from "./readings";

type IconCard = Pick<Card, "kind" | "asset" | "metricAccount" | "token">;

/** Where the row's picture comes from, or null when the campaign names no token. Pure. */
export function cardIconUrl(card: IconCard): string | null {
  const kind = kindName(card);
  if (kind === "price" || kind === "close") return feedIconUrl(card.asset?.split("/")[0] ?? null);
  if (card.token) return tokenIconUrl(card.token.mint);
  return kind === "burn" ? tokenIconUrl(card.metricAccount) : null;
}

export function CardIcon({ card }: { card: IconCard }) {
  const src = cardIconUrl(card);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const live = src !== null && failed !== src;
  return (
    <span className={cx("card-icon", live && loaded === src && "has-img")} aria-hidden="true">
      <KindTileOf card={card} small />
      {live ? (
        // eslint-disable-next-line @next/next/no-img-element -- a 30 px picture from our own origin, never optimised
        <img
          src={src}
          alt=""
          width={30}
          height={30}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(src)}
          onError={() => setFailed(src)}
        />
      ) : null}
    </span>
  );
}

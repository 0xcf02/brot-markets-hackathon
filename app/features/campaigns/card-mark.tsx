/**
 * Purpose: the mark of the token a campaign card asks about (Ronaldo, 2026-11-13: "some reference to the logo of each
 *          token chosen for the campaign ... with a little transparency, without much emphasis"): its logo drawn large
 *          and faint at the card's top right, only its left half showing (the card's edge cuts the rest), blended over
 *          the card (styles/ui/card.css). A price campaign's asset by our own large files (feed-icons.ts, 384 px, so
 *          the mark is never blurred); a graduation's or a pool average's token and a burn's mint by the icon service,
 *          as the one-line row's picture (card-icon.tsx); a check-in campaign by IslandDAO's palm (public/img/islanddao,
 *          its light logo on the dark theme and its dark one on the light theme), since the check-ins it reads are
 *          IslandDAO V5's. It shows only once the picture loads, and there is none when the campaign names no token (a
 *          stake pool, a validator, a lock) or the service has no picture: the normal case, never an error.
 *          Decorative (`alt=""`): the card's words say what it reads.
 * Version: 0.3.0 (IslandDAO's palm for the check-ins; 0.2.0, the large files and the left half; 0.1.0, the mark)
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import { useState } from "react";

import { cx } from "@/components/ui/cx";
import { feedMarkUrl } from "@/features/tokens/feed-icons";
import { cardIconUrl } from "./card-icon";
import type { Card } from "./model";
import { kindName } from "./readings";

type MarkCard = Pick<Card, "kind" | "asset" | "metricAccount" | "token">;

/** A mark's picture, and its twin for the light theme when the logo has one. */
export type Mark = { src: string; light: string | null };

/** IslandDAO's palm, from islanddao.org (public/img/islanddao/SOURCES.md). */
const ISLANDDAO: Mark = { src: "/img/islanddao/logo-light.webp", light: "/img/islanddao/logo-dark.webp" };

const only = (src: string | null): Mark | null => (src === null ? null : { src, light: null });

/** Where the mark comes from: a feed's large file, IslandDAO's palm, else the row's picture; null when there is none. */
export function cardMarkOf(card: MarkCard): Mark | null {
  const kind = kindName(card);
  if (kind === "price" || kind === "close") return only(feedMarkUrl(card.asset?.split("/")[0] ?? null));
  if (kind === "checkins") return ISLANDDAO;
  return only(cardIconUrl(card));
}

export function CardMark({ card }: { card: MarkCard }) {
  const mark = cardMarkOf(card);
  const [loaded, setLoaded] = useState<string | null>(null);
  if (mark === null) return null;
  // One picture, or a twin per theme: the stylesheet shows the one of the page's theme (styles/ui/card.css).
  const pictures: [string, string | undefined][] =
    mark.light === null
      ? [[mark.src, undefined]]
      : [
          [mark.src, "on-dark"],
          [mark.light, "on-light"],
        ];
  return (
    <span className={cx("card-mark", loaded === mark.src && "on")} aria-hidden="true" data-testid="card-mark">
      {pictures.map(([src, theme]) => (
        // eslint-disable-next-line @next/next/no-img-element -- a 384 px picture from our own origin, never optimised
        <img
          key={src}
          className={theme}
          src={src}
          alt=""
          width={384}
          height={384}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(mark.src)}
        />
      ))}
    </span>
  );
}

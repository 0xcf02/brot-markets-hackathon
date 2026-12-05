/**
 * Purpose: one slide of the home page's "Open now" row on a phone (2026-11-14, Ronaldo: the founder's design "Market
 *          Mobile" in place of the standard card, which left the live chart out): the kind tile, "Open now", the kind
 *          and the asset over the sentence, with the arrows beside it; the read card (home-phone-read.tsx, the live
 *          chart on a price campaign); each side's share with its amount, the pot bar, YES and NO with what 1 SOL
 *          returns now inside the button; then the pot with its bakers and the entries' countdown. No latest entries
 *          (Ronaldo). The wide slide (home-slide.tsx) is unchanged; home-feature.tsx picks one by the width. The head
 *          and the rest are the two rows the track lends the slide (ui/home-phone.css), so every head of the row is as
 *          tall as the tallest sentence (2026-11-16).
 * Version: 0.1.1 (the body under one wrapper, for the shared rows; 0.1.0)
 * Sprint:  outside the roadmap, 2026-11-14 and 16
 */
"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";

import { SplitBar } from "@/components/ui/split-bar";
import { KindTileOf, kindLabel } from "@/features/campaigns/card-parts";
import type { Card } from "@/features/campaigns/model";
import type { Reading } from "@/features/campaigns/readings";
import { short } from "@/features/usdc/money";
import { HOME, LIVE, PHONE } from "./copy";
import { HomePhoneRead } from "./home-phone-read";
import { sides } from "./home-slide";
import { countdown, useTicking } from "./use-ticking";
import { kindAnswers } from "@/features/cake/view";

type Props = {
  card: Card;
  index: number;
  total: number;
  /** The slide on screen: only its chart and countdown keep moving. */
  active: boolean;
  now: bigint;
  reading: Reading | null | undefined;
  /** Shows the slide at this place (the row wraps around). */
  onGo: (k: number) => void;
};

export function HomePhone({ card, index, total, active, now, reading, onGo }: Props) {
  const names = kindAnswers(card.kind, reading?.cake);
  const tick = useTicking(now, active);
  const yes = card.yesShare === null ? null : Math.round(card.yesShare * 100);
  const lone = (card.yesLamports === 0n) !== (card.noLamports === 0n);
  const s = sides(card);
  const asset = card.asset ?? `${card.metricAccount.slice(0, 4)}…${card.metricAccount.slice(-4)}`;
  const closeAt = card.entriesCloseAt;
  // As in the design, the button holds its side and what 1 SOL returns now; it opens the campaign with that side.
  const side = (key: "yes" | "no", sub: string) => (
    <Link className={`hp-side ${key}`} href={`/c/${card.id}?side=${key}`}>
      <b>{names[key]}</b>
      {sub ? <small>{sub}</small> : null}
    </Link>
  );
  return (
    <article className="home-slide home-phone" role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${total}`}>
      <div className="hp-head">
        <KindTileOf card={card} />
        <div className="hp-title">
          <span className="hp-cap">
            <i aria-hidden="true" />
            <span>{`${HOME.openNow} · ${kindLabel(card)} · ${asset}`}</span>
          </span>
          <Link className="hp-q" href={`/c/${card.id}`}>
            {card.title}
          </Link>
        </div>
        {total > 1 ? (
          <span className="hp-arrows">
            <button type="button" className="icon-btn" aria-label={PHONE.previous} onClick={() => onGo(index - 1)}>
              <ArrowLeft className="size-[15px]" aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn" aria-label={PHONE.next} onClick={() => onGo(index + 1)}>
              <ArrowRight className="size-[15px]" aria-hidden="true" />
            </button>
          </span>
        ) : null}
      </div>
      <div className="hp-body">
        <HomePhoneRead card={card} reading={reading} now={now} active={active} />
        <div className="hp-chance">
          {yes === null ? (
            <p className="hp-none">{PHONE.noEntries}</p>
          ) : (
            <div className="hp-split">
              <span className="y">
                <b className="num">{yes}%</b>
                <small>{names.yes} · {short(card.yesLamports, card.money)}</small>
              </span>
              {lone ? <span className="chip">{PHONE.lone}</span> : null}
              <span className="n">
                <small>{short(card.noLamports, card.money)} · {names.no}</small>
                <b className="num">{100 - yes}%</b>
              </span>
            </div>
          )}
          <SplitBar
            yes={Number(card.yesLamports)}
            no={Number(card.noLamports)}
            prize={Number(card.prizeLamports)}
            sponsor={Number(card.sponsorLamports ?? 0n)}
            names={names}
          />
          <div className="hp-sides">
            {side("yes", s.yes)}
            {side("no", s.no)}
          </div>
        </div>
        <div className="hp-tiles">
          <div>
            <small>{PHONE.pot(card.entries)}</small>
            <b className="num accent">{short(card.potLamports + card.prizeLamports, card.money)}</b>
          </div>
          <div>
            <small>{LIVE.entriesClose}</small>
            <b className="num">{closeAt === null ? "—" : (countdown(closeAt, tick) ?? LIVE.over)}</b>
          </div>
        </div>
      </div>
    </article>
  );
}

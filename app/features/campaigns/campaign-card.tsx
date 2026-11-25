/**
 * Purpose: one campaign's card (Sprint 10), in the approved prototype's structure (prototype-lab/campaigns, ui/card.js
 *          and css/card.css): kind and state, the sentence, the value read now against the target, each side's share
 *          of the entries with the pot bar, YES and NO shortcuts while entries are open (the button holds only its
 *          side; what 1 SOL returns now, the entry panel's own estimate, sits under it, as in the entry panel), the
 *          line past entries otherwise (Sprint 12), the creator notice on burn, lock and stake campaigns (BR-26, as a
 *          chip with the campaign page's words), the pot, the close and the save. Since Sprint 43 a graduation card
 *          names its token under the kind: icon, ticker and mint, copyable, with its explorer link (TokenLabel).
 *          A closed campaign's card (2026-11-12) has no live line and links its own opening. Since 2026-11-13 (Ronaldo)
 *          the pot starts with its coin's logo (SOL or USDC) and the token the question is about marks the card, faint
 *          (card-mark.tsx).
 * Version: 0.3.5 (Sprint 46: no creator chip on a Clock campaign; 0.3.4, the pot's coin and the token's mark; 0.3.3, closed cards; 0.3.2, Sprint 43: the token's label; 0.3.1, the estimate under each side's button; 0.3.0, the UI overhaul)
 * Sprint:  10 (site: campaign list); 12; 13; the sixth kind's site; 43; 47 (kind 19: its answers' names and its
 *          sentence from its Cake, no read line, no creator chip)
 */
import Link from "next/link";
import { AlertTriangle, Bookmark, Check, Clock, RotateCcw, X } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { SplitBar } from "@/components/ui/split-bar";
import { CREATOR_NOTICE } from "@/features/campaign-page/copy";
import { PANEL } from "@/features/entry/copy";
import { perOne } from "@/features/entry/estimate";
import { feedIconUrl } from "@/features/tokens/feed-icons";
import { TokenLabel } from "@/features/tokens/token-label";
import { cardHref } from "./card-key";
import { CardMark } from "./card-mark";
import { CardChipView, KindTileOf, kindLabel } from "./card-parts";
import { CAKE_COPY } from "@/features/cake/copy";
import { YES_NO, type AnswerNames } from "@/features/cake/view";
import type { Card } from "./model";
import { ReadLine } from "./read-line";
import type { Reading } from "./readings";
import { relative, soon } from "./when";
import { short } from "../usdc/money";

function Sides({ card, names }: { card: Card; names: AnswerNames }) {
  const empty = card.yesLamports === 0n && card.noLamports === 0n;
  const per = (side: "yes" | "no") => {
    if (empty) return "";
    const mine = side === "yes" ? card.yesLamports : card.noLamports;
    const other = side === "yes" ? card.noLamports : card.yesLamports;
    if (mine === 0n) return "be first";
    if (other === 0n) return `refund if ${side === "yes" ? names.no : names.yes} stays empty`;
    const bps = side === "yes" ? card.estYesBps : card.estNoBps;
    return bps === null ? "" : PANEL.perOne(perOne(bps));
  };
  // As in the entry panel: the button holds only its side, and what 1 SOL returns sits under it; one link takes both.
  const button = (side: "yes" | "no") => {
    const line = per(side);
    return (
      <Link className="side-cell" href={cardHref(card, side)}>
        <span className={`side-btn ${side}`}>{names[side]}</span>
        {line ? <span className="side-est">{line}</span> : null}
      </Link>
    );
  };
  const note = empty ? "No entries yet" : card.yesLamports === 0n || card.noLamports === 0n ? "One-sided so far" : "";
  return (
    <>
      <div className="card-sides">
        {button("yes")}
        {button("no")}
      </div>
      {note ? <p className="card-note">{note}</p> : null}
    </>
  );
}

function Status({ card }: { card: Card }) {
  const paid = card.chip === "paid" || card.chip === "final";
  const answer = card.outcome === "Yes" ? " yes" : card.outcome === "No" ? " no" : "";
  const tone = paid ? `paid${answer}` : card.chip === "in_review" ? "review" : card.chip;
  const Icon = paid ? Check : card.chip === "void" ? X : card.chip === "refunded" ? RotateCcw : Clock;
  return (
    <p className={cx("card-status", tone)} data-testid="card-state">
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{card.stateLine}</span>
    </p>
  );
}

export function CampaignCard(props: {
  card: Card;
  now: bigint;
  reading: Reading | null | undefined;
  /** The creation box's "as it will appear": no live line, since nothing reads a campaign before it opens. */
  preview?: boolean;
  saved: boolean;
  onToggle: () => void;
}) {
  const { card, now } = props;
  // Sprint 47: kind 19 names its answers and asks its question from its Cake, once read; never YES and NO.
  const cake = card.kind === "CakeAnswer";
  const names = cake ? (props.reading?.cake?.answers ?? card.cake?.names ?? CAKE_COPY.neutral) : YES_NO;
  const title = cake && props.reading?.cake ? `${props.reading.cake.sentence}?` : card.title;
  const yes = card.yesShare === null ? null : Math.round(card.yesShare * 100);
  const share = (n: number | null) => (n === null ? "–" : `${n}%`);
  const open = card.chip === "open";
  return (
    <article className="card" data-perch={`card-${card.id}`} data-perch-x="0.86" data-perch-size="0.74">
      <CardMark card={card} />
      <div className="card-top">
        <KindTileOf card={card} />
        <div className="card-kind">
          <b>{props.reading?.cake?.kindName ?? kindLabel(card)}</b>
          {card.token ? (
            <TokenLabel token={card.token} />
          ) : (
            <span>{card.asset ?? `${card.metricAccount.slice(0, 4)}…${card.metricAccount.slice(-4)}`}</span>
          )}
        </div>
        <div className="card-chips">
          <CardChipView chip={card.chip} />
        </div>
      </div>
      <Link className="card-title" href={cardHref(card)}>
        {title}
      </Link>
      {props.preview || card.opening !== undefined || cake ? null : <ReadLine card={card} reading={props.reading} />}
      <div
        className="card-chance"
        aria-label={`Share of the entries: ${names.yes} ${yes === null ? "none yet" : `${yes}%`}, ${names.no} ${yes === null ? "none yet" : `${100 - yes}%`}`}
      >
        <span className="y">
          <small>{names.yes}</small>
          <strong className="num">{share(yes)}</strong>
        </span>
        <span className="n">
          <small>{names.no}</small>
          <strong className="num">{share(yes === null ? null : 100 - yes)}</strong>
        </span>
      </div>
      <SplitBar
        thin
        yes={Number(card.yesLamports)}
        no={Number(card.noLamports)}
        prize={Number(card.prizeLamports)}
        sponsor={Number(card.sponsorLamports ?? 0n)}
        names={names}
      />
      {open ? <Sides card={card} names={names} /> : <Status card={card} />}
      {card.kind !== "PriceTouch" && card.kind !== "ClockAtLeast" && !cake ? (
        <span className="chip card-creator" title={CREATOR_NOTICE}>
          <AlertTriangle className="size-3" aria-hidden="true" />
          Creator may control the result
        </span>
      ) : null}
      <div className="card-foot">
        <span className="card-pot" data-money={card.money}>
          {/* eslint-disable-next-line @next/next/no-img-element -- the pot's coin, 14 px from our own origin */}
          <img className="pot-coin" src={feedIconUrl(card.money) ?? ""} alt="" width={14} height={14} />
          Pot <b className="tabular">{short(card.potLamports + card.prizeLamports, card.money)}</b>
        </span>
        <span aria-hidden="true">·</span>
        {open && card.entriesCloseAt !== null ? (
          <span>
            Entries close{" "}
            <span className={soon(card.entriesCloseAt, now) ? "soon" : ""}>{relative(card.entriesCloseAt, now)}</span>
          </span>
        ) : (
          <span>{`${card.entries} ${card.entries === 1 ? "baker" : "bakers"}`}</span>
        )}
        {card.creatorIsTeam ? (
          <>
            <span aria-hidden="true">·</span>
            <span>Team</span>
          </>
        ) : null}
        <button
          type="button"
          className="save"
          aria-pressed={props.saved}
          aria-label={`${props.saved ? "Remove from" : "Add to"} saved: ${card.title}`}
          onClick={props.onToggle}
        >
          <Bookmark className="size-[15px]" aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

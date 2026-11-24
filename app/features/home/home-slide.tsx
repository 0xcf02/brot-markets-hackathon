/**
 * Purpose: one slide of the home page's "Open now" carousel (the approved prototype's `.home-slide`): the kind, the
 *          sentence, each side's share in large type, the pot bar with its legend, YES and NO shortcuts (the button holds
 *          only its side; what 1 SOL returns now sits under it, as in the entry panel), the pot and its bakers; the
 *          proof panel beside it. A phone gets its own slide instead (home-phone.tsx, since 2026-11-14; until then the
 *          standard card, hidden here on wider screens). The line under the
 *          sides ("Estimates, not promises…", or the one-sided refund) went on 2026-11-13 (Ronaldo): the buttons keep
 *          their own words, and the campaign page says the rules before signing. A price campaign's slide (0.2.0, the
 *          founder's design "2a") adds the latest entries under the sides, its pot in the accent, and the live panel
 *          with the chart (home-live.tsx) in place of the proof panel; `active` is the slide on screen.
 * Version: 0.2.1 (the phone's slide apart, no hidden card; 0.2.0, a price campaign's live slide; 0.1.3, the line
 *          under the sides removed; 0.1.2, Sprint 34)
 * Sprint:  10 (campaign list), in the UI overhaul; the sixth kind's site; 34; outside the roadmap, 2026-11-13 and 14
 */
import Link from "next/link";

import { SplitBar } from "@/components/ui/split-bar";
import { PANEL } from "@/features/entry/copy";
import { perOne } from "@/features/entry/estimate";
import { KindTileOf, kindLabel } from "@/features/campaigns/card-parts";
import type { Card } from "@/features/campaigns/model";
import { kindName, type Reading } from "@/features/campaigns/readings";
import { short } from "@/features/usdc/money";
import { HomeEntries } from "./home-entries";
import { HomeLive } from "./home-live";
import { HomeProof } from "./home-proof";
import { kindAnswers, YES_NO, type AnswerNames } from "@/features/cake/view";

type Props = {
  card: Card;
  index: number;
  total: number;
  /** The slide on screen: only its chart and countdowns keep moving. */
  active: boolean;
  now: bigint;
  reading: Reading | null | undefined;
};

/** What sits under each side's button (inside it, on the phone's slide): what 1 SOL returns now, or the one-sided
 * refund and "be first". */
export function sides(card: Card, names: AnswerNames = YES_NO): { yes: string; no: string } {
  const { yesLamports: y, noLamports: n } = card;
  if (y === 0n && n === 0n) return { yes: "", no: "" };
  const est = (bps: bigint | null) => (bps === null ? "" : PANEL.perOne(perOne(bps)));
  if (n === 0n) return { yes: `refund if ${names.no} stays empty`, no: "be first" };
  if (y === 0n) return { yes: "be first", no: `refund if ${names.yes} stays empty` };
  return { yes: est(card.estYesBps), no: est(card.estNoBps) };
}

export function HomeSlide({ card, index, total, active, now, reading }: Props) {
  const priced = ["price", "close"].includes(kindName(card));
  const yes = card.yesShare === null ? null : Math.round(card.yesShare * 100);
  const lone = (card.yesLamports === 0n) !== (card.noLamports === 0n);
  const names = kindAnswers(card.kind, reading?.cake);
  const s = sides(card, names);
  const empty = yes === null;
  // As in the entry panel: the button holds only its side, and what 1 SOL returns sits under it; one link takes both.
  const side = (key: "yes" | "no", sub: string) => (
    <Link className="side-cell" href={`/c/${card.id}?side=${key}`}>
      <span className={`side-btn ${key}`}>{names[key]}</span>
      {sub ? <span className="side-est">{sub}</span> : null}
    </Link>
  );
  return (
    <article className="home-slide" role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${total}`}>
      <div className="home-slide-main">
        <div className="home-slide-head">
          <KindTileOf card={card} />
          <span className="card-kind">
            <b>{kindLabel(card)}</b>
            <span>{card.asset ?? `${card.metricAccount.slice(0, 4)}…${card.metricAccount.slice(-4)}`}</span>
          </span>
        </div>
        <Link className="home-slide-title" href={`/c/${card.id}`}>
          {card.title}
        </Link>
        {empty ? (
          <p className="home-chance none">No entries yet</p>
        ) : (
          <div className="home-chance">
            <span className="y">
              <small>{names.yes}</small>
              <strong className="num">{yes}%</strong>
            </span>
            {lone ? <span className="chip">One-sided so far</span> : null}
            <span className="n">
              <small>{names.no}</small>
              <strong className="num">{100 - (yes ?? 0)}%</strong>
            </span>
          </div>
        )}
        <div>
          <SplitBar
            yes={Number(card.yesLamports)}
            no={Number(card.noLamports)}
            prize={Number(card.prizeLamports)}
            sponsor={Number(card.sponsorLamports ?? 0n)}
            names={names}
          />
          {empty ? null : (
            <div className="split-legend">
              <span className="y">
                {names.yes} <b>{yes}%</b> · {short(card.yesLamports, card.money)}
              </span>
              <span className="n">
                {names.no} <b>{100 - (yes ?? 0)}%</b> · {short(card.noLamports, card.money)}
              </span>
            </div>
          )}
        </div>
        <div className="home-sides">
          {side("yes", s.yes)}
          {side("no", s.no)}
        </div>
        {priced ? <HomeEntries card={card} now={now} /> : null}
        <p className={priced ? "home-pot accent" : "home-pot"}>
          {priced ? (
            <b>{short(card.potLamports + card.prizeLamports, card.money)}</b>
          ) : (
            <>
              <b>{short(card.potLamports + card.prizeLamports, card.money).replace(` ${card.money}`, "")}</b>{" "}
              {card.money}
            </>
          )}{" "}
          in the pot · {card.entries} {card.entries === 1 ? "baker" : "bakers"}
        </p>
      </div>
      {priced ? (
        <HomeLive card={card} reading={reading} now={now} active={active} />
      ) : (
        <HomeProof card={card} reading={reading} now={now} />
      )}
    </article>
  );
}

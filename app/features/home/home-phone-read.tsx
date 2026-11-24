/**
 * Purpose: the read card of the home page's phone slide (2026-11-14, the founder's design "Market Mobile"): on a price
 *          campaign, the price now with "LIVE" and its flash at each update, the 24h, 7d and 30d tabs, the target,
 *          "if read now" and the live chart, shorter than the wide slide's (the same read, use-live-chart.ts); the tabs
 *          sit between the price and the target as drawn, and move down beside "if read now" when a long price leaves
 *          them no room (measured before paint); on the other kinds, the value read now against the target and "if
 *          read now", with the creator notice. No facts: the pot and the entries' countdown sit under the sides.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-14
 */
"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";

import { BOUGHT, CREATOR_NOTICE } from "@/features/campaign-page/copy";
import { valueText } from "@/features/campaign-page/format";
import type { Card } from "@/features/campaigns/model";
import { comparator, kindName, type Reading } from "@/features/campaigns/readings";
import { RANGES } from "@/features/price-chart/history";
import { PriceChart } from "@/features/price-chart/price-chart";
import { LIVE, PHONE } from "./copy";
import { kindAnswers } from "@/features/cake/view";
import { IfNow, readField } from "./home-proof";
import { useLiveChart } from "./use-live-chart";

/** The chart's height on a phone, in px (the wide slide's is 210 and up). */
const CHART_H = 150;

type Props = { card: Card; reading: Reading | null | undefined; now: bigint; active: boolean };

function Goal({ card, reading }: { card: Card; reading?: Reading | null }) {
  // Sprint 47's fix round: kind 19 has no target; its two answers stand in the goal's place, never YES.
  if (kindName(card) === "cake") {
    const names = kindAnswers(card.kind, reading?.cake);
    return (
      <span className="hp-goal">
        <b className="num">{`${names.yes} or ${names.no}`}</b>
      </span>
    );
  }
  return (
    <span className="hp-goal">
      <span className="hl-cap">{PHONE.yesIf(comparator(card))}</span>
      <b className="num">
        {card.target === null ? "—" : valueText(kindName(card), card.target, card.priceExponent, card.asset)}
      </b>
    </span>
  );
}

/** Whether the head row holds the price, the tabs and the target without spilling, measured again when `key` (the
 * texts it holds) changes; until measured, it is tried with the tabs in. */
function useHeadFits(key: string) {
  const head = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ key: "", fits: true });
  useLayoutEffect(() => {
    const el = head.current;
    if (!el || fit.key === key) return;
    setFit({ key, fits: el.scrollWidth <= el.clientWidth + 1 });
  }, [key, fit.key]);
  return { head, fits: fit.key === key ? fit.fits : true };
}

function Live({ card, reading: page, now, active }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const { range, setRange, history, price, reading, above, asset, target, points } = useLiveChart(
    card,
    page,
    now,
    active,
    panel,
  );
  const shown = reading ? valueText(kindName(card), reading.value, reading.exponent, card.asset) : "—";
  const { head, fits } = useHeadFits(`${asset}|${shown}|${card.target}`);
  const ranges = (
    <span className="hl-ranges" role="group" aria-label={LIVE.ranges}>
      {RANGES.map((r) => (
        <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)}>
          {r}
        </button>
      ))}
    </span>
  );
  return (
    <div ref={panel} className="hp-read">
      <div ref={head} className="hp-read-head">
        <span>
          <span className="hl-cap">
            {PHONE.now(asset)}
            <span className="hl-live">
              <span className="hl-dot" aria-hidden="true">
                <i />
                <b key={price.seq} />
              </span>
              {LIVE.live}
            </span>
          </span>
          <b key={price.seq} className={price.move ? `hl-price num ${price.move}` : "hl-price num"}>
            {shown}
          </b>
        </span>
        {fits ? ranges : null}
        <Goal card={card} reading={reading} />
      </div>
      {fits ? (
        <IfNow card={card} reading={reading} />
      ) : (
        <div className="hl-row">
          <IfNow card={card} reading={reading} />
          {ranges}
        </div>
      )}
      {target === null ? null : history.status === "loading" && points.length === 0 ? (
        <div className="pc skel" aria-hidden="true" />
      ) : (
        <PriceChart
          key={range}
          points={points}
          target={target}
          above={above}
          usd={asset.endsWith("/USD")}
          label={LIVE.chart(asset)}
          hint={LIVE.hint}
          reset={LIVE.reset}
          pulse={price.seq}
          minHeight={CHART_H}
        />
      )}
      {history.status === "failed" ? <p className="hl-note">{LIVE.noHistory}</p> : null}
    </div>
  );
}

function Proof({ card, reading }: Props) {
  const kind = kindName(card);
  return (
    <div className="hp-read">
      <div className="hp-read-head">
        <span>
          <span className="hl-cap">{readField(card)}</span>
          <b className="num">{reading && kind !== "cake" ? valueText(kind, reading.value, reading.exponent, card.asset) : "—"}</b>
        </span>
        <Goal card={card} reading={reading} />
      </div>
      <IfNow card={card} reading={reading} />
      {/* Sprint 46: nobody moves the Clock, so a Clock campaign's opener controls nothing. */}
      {kind === "clock" || kind === "cake" ? null : (
        <p className="home-creator">
          <AlertTriangle className="size-3.5" aria-hidden="true" />
          <span>{kind === "curve" ? BOUGHT : CREATOR_NOTICE}</span>
        </p>
      )}
    </div>
  );
}

export function HomePhoneRead(props: Props) {
  const kind = kindName(props.card);
  return kind === "price" || kind === "close" ? <Live {...props} /> : <Proof {...props} />;
}

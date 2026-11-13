/**
 * Purpose: the read panel of a price campaign's slide (2026-11-13, the founder's design "2a" from Claude Design, in
 *          its colours): the price now with "LIVE" and the target, "if read now" with the distance, the 24h, 7d and 30d
 *          tabs over the live line chart (features/price-chart: the price account the program reads, as the indexer
 *          recorded it, with the updates seen since as its tip), then the two countdowns ticking each second with their
 *          UTC moments, who opened it, the account, the last read and who reads it. Other kinds keep home-proof.tsx.
 *          Since 0.2.0 the slide on screen reads its account every 3 s (use-live-price.ts), and each real update
 *          flashes the price green when it rose and red when it fell, adds the point to the line, and pings the
 *          chart's dot and the "LIVE" dot like a radar (Ronaldo, 2026-11-13).
 * Version: 0.2.0 (the price follows each update; 0.1.0, the design "2a")
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import { useRef, useState, type ReactNode } from "react";

import { utc, valueText } from "@/features/campaign-page/format";
import type { Card } from "@/features/campaigns/model";
import { comparator, kindName, type Reading } from "@/features/campaigns/readings";
import { RANGES, withTicks, type Range } from "@/features/price-chart/history";
import { PriceChart } from "@/features/price-chart/price-chart";
import { useFeedHistory } from "@/features/price-chart/use-feed-history";
import { LIVE } from "./copy";
import { IfNow } from "./home-proof";
import { useLivePrice } from "./use-live-price";
import { countdown, useTicking } from "./use-ticking";

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

type Props = { card: Card; reading: Reading | null | undefined; now: bigint; active: boolean };

export function HomeLive({ card, reading: page, now, active }: Props) {
  const kind = kindName(card);
  const [range, setRange] = useState<Range>("7d");
  const history = useFeedHistory(card.metricAccount, range, active);
  const tick = useTicking(now, active);
  const panel = useRef<HTMLDivElement>(null);
  const price = useLivePrice(card, page, active, panel);
  const reading = price.reading;
  const above = comparator(card) === "≥";
  const asset = card.asset ?? "Price";
  const target = card.target === null ? null : Number(card.target) * 10 ** card.priceExponent;
  // A price always carries its publish time; without one, the price read now sits at the chain's time.
  const tip =
    reading && reading.at === undefined ? [{ t: Number(now), v: Number(reading.value) * 10 ** reading.exponent }] : price.ticks;
  const points = history.status === "ready" ? withTicks(history.history.points, tip) : [...tip];
  const moment = (label: string, at: bigint | null) =>
    at === null ? null : (
      <Fact label={label}>
        <b className="hl-count num">{countdown(at, tick) ?? LIVE.over}</b>
        <small>{utc(at)}</small>
      </Fact>
    );
  return (
    <div ref={panel} className="home-proof home-live">
      <div className="hl-head">
        <span>
          <span className="hl-cap">
            {LIVE.priceNow(asset)}
            <span className="hl-live">
              <span className="hl-dot" aria-hidden="true">
                <i />
                <b key={price.seq} />
              </span>
              {LIVE.live}
            </span>
          </span>
          <b key={price.seq} className={price.move ? `hl-price num ${price.move}` : "hl-price num"}>
            {reading ? valueText(kind, reading.value, reading.exponent, card.asset) : "—"}
          </b>
        </span>
        <span className="hl-goal">
          <span className="hl-cap">{LIVE.yesIf(above)}</span>
          <b className="num">{card.target === null ? "—" : valueText(kind, card.target, card.priceExponent, card.asset)}</b>
        </span>
      </div>
      <div className="hl-row">
        <IfNow card={card} reading={reading} />
        <div className="hl-ranges" role="group" aria-label={LIVE.ranges}>
          {RANGES.map((r) => (
            <button key={r} type="button" aria-pressed={r === range} onClick={() => setRange(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>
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
        />
      )}
      {history.status === "failed" ? <p className="hl-note">{LIVE.noHistory}</p> : null}
      <dl className="hl-facts">
        {moment(LIVE.entriesClose, card.entriesCloseAt)}
        {moment(LIVE.deadline, card.deadlineAt)}
        <Fact label={LIVE.openedBy}>
          {card.creatorIsTeam ? "Brot team (free)" : <span className="mono">{short(card.creator)} (paid)</span>}
        </Fact>
        <Fact label={LIVE.account}>
          <span className="mono" title={card.metricAccount}>
            {short(card.metricAccount)}
          </span>
        </Fact>
        <Fact label={LIVE.lastRead}>
          <b>{reading ? "just now" : "No reading yet"}</b>
        </Fact>
        <Fact label={LIVE.whoReads}>
          <b>{LIVE.whoReadsValue}</b>
        </Fact>
      </dl>
    </div>
  );
}

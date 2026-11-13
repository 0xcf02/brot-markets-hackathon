/**
 * Purpose: the read panel of a price campaign's slide (2026-11-13, the founder's design "2a" from Claude Design, in
 *          its colours): the price now with "LIVE" and the target, "if read now" with the distance, the 24h, 7d and 30d
 *          tabs over the live line chart (features/price-chart: the price account the program reads, as the indexer
 *          recorded it, with the price read now as its tip), then the two countdowns ticking each second with their
 *          UTC moments, who opened it, the account, the last read and who reads it. Other kinds keep home-proof.tsx.
 * Version: 0.1.0
 * Sprint:  outside the roadmap, 2026-11-13
 */
"use client";

import { useState, type ReactNode } from "react";

import { utc, valueText } from "@/features/campaign-page/format";
import type { Card } from "@/features/campaigns/model";
import { comparator, kindName, type Reading } from "@/features/campaigns/readings";
import { RANGES, withLive, type Range } from "@/features/price-chart/history";
import { PriceChart } from "@/features/price-chart/price-chart";
import { useFeedHistory } from "@/features/price-chart/use-feed-history";
import { LIVE } from "./copy";
import { IfNow } from "./home-proof";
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

export function HomeLive({ card, reading, now, active }: Props) {
  const kind = kindName(card);
  const [range, setRange] = useState<Range>("7d");
  const history = useFeedHistory(card.metricAccount, range, active);
  const tick = useTicking(now, active);
  const above = comparator(card) === "≥";
  const asset = card.asset ?? "Price";
  const target = card.target === null ? null : Number(card.target) * 10 ** card.priceExponent;
  const live = reading ? { t: Number(now), v: Number(reading.value) * 10 ** reading.exponent } : null;
  const points = history.status === "ready" ? withLive(history.history.points, live) : live ? [live] : [];
  const moment = (label: string, at: bigint | null) =>
    at === null ? null : (
      <Fact label={label}>
        <b className="hl-count num">{countdown(at, tick) ?? LIVE.over}</b>
        <small>{utc(at)}</small>
      </Fact>
    );
  return (
    <div className="home-proof home-live">
      <div className="hl-head">
        <span>
          <span className="hl-cap">
            {LIVE.priceNow(asset)}
            <span className="hl-live">
              <i aria-hidden="true" />
              {LIVE.live}
            </span>
          </span>
          <b key={reading?.value.toString() ?? "none"} className="hl-price num">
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
      {target === null ? null : history.status === "loading" && !live ? (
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

/**
 * Purpose: the read panel of a home slide (the approved prototype's `.home-proof`, where the old chart was): the value
 *          read now against the target, "if read now" with the distance, who opened the campaign, the account, who
 *          reads it, the two moments in UTC, and the creator notice on burn, lock and stake campaigns; on a graduation
 *          campaign, the share of its curve filled and the risk that anyone may pay the rest of it. No head row since
 *          0.3.0 (Ronaldo, 2026-11-13: no "On-chain read" with its eye, no "Pyth …, sponsored feed"; the account is
 *          in the facts below).
 * Version: 0.3.1 (Sprint 46: kinds 9 and 10, read by the program itself; 0.3.0, the head row removed; 0.2.0, the sixth
 *          kind; 0.1.1, a price in US$ with "$")
 * Sprint:  10 (campaign list), in the UI overhaul; the sixth kind's site; outside the roadmap, 2026-11-13; 46
 */
import { AlertTriangle } from "lucide-react";

import { BOUGHT, CREATOR_NOTICE } from "@/features/campaign-page/copy";
import { filledText } from "@/features/campaign-page/curve";
import { utc, valueText } from "@/features/campaign-page/format";
import type { Card } from "@/features/campaigns/model";
import { comparator, kindName, type Reading } from "@/features/campaigns/readings";
import { relative } from "@/features/campaigns/when";
import { CAKE_COPY } from "@/features/cake/copy";
import { kindAnswers } from "@/features/cake/view";

const FIELD = {
  price: "price now",
  burn: "Supply now",
  lock: "Locked now",
  pool: "Pool total now",
  stake: "Stake",
  curve: "Raised now",
  checkins: "Checked in that day",
  average: "Average so far",
  close: "price now",
  // Sprint 46 [PROP]: kinds 9 and 10, whose cards carry no reading.
  clock: "The network's Clock",
  "stake-share": "Share of the stake",
  cake: "The Cake",
  // Sprint 55 [PROP]: kinds 11 to 15, 17 and 18, each a counter or a stamp the program reads from its own account.
  "damm-fees": "Pool fees now",
  "amm-locked-lp": "Locked LP now",
  "clmm-fees": "Pool fees now",
  "curve-within": "Raised now",
  "pepper-curve": "Raised now",
  "kamino-vault-fees": "Vault fees now",
  "hub-burns": "Burned now",
};
const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;

/** "If read now: NO · $20.16 to go (+25.3%)"; also the live panel's (home-live.tsx). */
export function IfNow({ card, reading }: { card: Card; reading: Reading | null | undefined }) {
  const kind = kindName(card);
  if (kind === "stake" || kind === "stake-share")
    return <p className="home-ifnow">Read in the measured epoch, by the program itself.</p>;
  // Sprint 46 [PROP]: the Clock is no account's bytes; the program reads it itself.
  if (kind === "clock") return <p className="home-ifnow">Read from the network&apos;s Clock, by the program itself.</p>;
  // Sprint 47 [PROP]: kind 19's answer is its Cake's, recorded at its moments; nothing is read now.
  if (kind === "cake") return <p className="home-ifnow">{CAKE_COPY.recordedAt(reading?.cake?.epochs)}</p>;
  if (!reading || card.target === null) return <p className="home-ifnow">No reading yet</p>;
  if (reading.ifReadNow === null) return <p className="home-ifnow">A read now decides nothing yet.</p>;
  const met = reading.ifReadNow === "YES";
  const gap = card.target > reading.value ? card.target - reading.value : reading.value - card.target;
  const share = reading.value === 0n ? null : ((Number(gap) / Number(reading.value)) * 100).toFixed(1);
  const up = comparator(card) === "≥";
  // A curve's distance is the share of it filled, not the gap over what it raised (+400,000% on a new curve).
  const bps = kind === "curve" && card.target > 0n ? Number((reading.value * 10_000n) / card.target) : null;
  const filled = bps === null ? null : filledText(Math.min(bps, 10_000));
  return (
    <p className="home-ifnow">
      If read now: <b className={met ? "y" : "n"}>{met ? "YES" : "NO"}</b>
      {met
        ? ""
        : ` · ${valueText(kind, gap, reading.exponent, card.asset)} to go${
            filled ? ` (${filled} filled)` : share ? ` (${up ? "+" : "−"}${share}%)` : ""
          }`}
    </p>
  );
}

/** What the read panel calls the value read now ("SOL/USD price now", "Supply now"); also the phone's read card. */
export function readField(card: Card): string {
  const kind = kindName(card);
  return kind === "price" || kind === "close" ? `${card.asset ?? "The"} ${FIELD.price}` : FIELD[kind];
}

export function HomeProof({ card, reading, now }: { card: Card; reading: Reading | null | undefined; now: bigint }) {
  const kind = kindName(card);
  const field = readField(card);
  return (
    <div className="home-proof">
      <div className="read-values">
        <div>
          <small>{field}</small>
          <b className="num">{reading && kind !== "cake" ? valueText(kind, reading.value, reading.exponent, card.asset) : "—"}</b>
        </div>
        <div>
          <small>{kind === "cake" ? (reading?.cake?.kindName ?? CAKE_COPY.kind) : `YES if ${comparator(card) === "≥" ? "at or above" : "at or below"}`}</small>
          <b className="num dim">
            {kind === "cake"
              ? `${kindAnswers(card.kind, reading?.cake).yes} or ${kindAnswers(card.kind, reading?.cake).no}`
              : card.target === null
                ? "—"
                : valueText(kind, card.target, card.priceExponent, card.asset)}
          </b>
        </div>
      </div>
      <IfNow card={card} reading={reading} />
      <dl className="rows home-facts">
        <div>
          <dt>Opened by</dt>
          <dd>
            {card.creatorIsTeam ? "Brot team (free)" : <span className="mono">{short(card.creator)} (paid)</span>}
          </dd>
        </div>
        <div>
          <dt>Account</dt>
          <dd className="mono" title={card.metricAccount}>
            {short(card.metricAccount)}
          </dd>
        </div>
        <div>
          <dt>Last read</dt>
          <dd>{reading ? "just now" : "No reading yet"}</dd>
        </div>
        <div>
          <dt>Who reads it</dt>
          <dd>Brot&apos;s service; anyone can re-check</dd>
        </div>
      </dl>
      <dl className="rows moments-rows">
        {(
          [
            ["Entries close", card.entriesCloseAt],
            ["Deadline", card.deadlineAt],
          ] as const
        ).map(([label, at]) =>
          at === null ? null : (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {relative(at, now)}
                <small>{utc(at)}</small>
              </dd>
            </div>
          ),
        )}
      </dl>
      {kind !== "price" && kind !== "close" && kind !== "clock" && kind !== "cake" ? (
        <p className="home-creator">
          <AlertTriangle className="size-3.5" aria-hidden="true" />
          <span>{kind === "curve" ? BOUGHT : CREATOR_NOTICE}</span>
        </p>
      ) : null}
    </div>
  );
}

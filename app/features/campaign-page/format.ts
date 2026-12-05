/**
 * Purpose: how the campaign page writes what it read: a value in its field's units (a price in the feed's exponent, a
 *          supply or a liquidity as a whole number, a pool or a stake in SOL), a moment in UTC (the SDK's, exact) and
 *          in the visitor's own time zone, an age in seconds and minutes, a countdown to a deadline, and the public
 *          state's chip. Money never passes through a float; a price is shown through Sprint 10's target format so the
 *          page agrees with the list. A pool-average campaign's price per token in its pool's quote (Sprint 43).
 * Version: 0.1.7 (Sprint 46: a stake share in percent; 0.1.6, 2026-11-13: the refunded chip; Sprint 43: the pool average's price; 0.1.4, the deadline's countdown; 0.1.3, the UI overhaul: "$" on a price in US$; 0.1.2, Sprint 19: the
 *          grouping is the sentence's; burn and lock values with their unit)
 * Sprint:  11 (site: campaign page and entry); 19; 43
 */
import { bytesToHex, formatUtc, SettleMode, type PublicView } from "@brot/sdk/read";

import { poolValueText } from "../campaigns/pool-unit";
import { assetOf, groupedDigits as grouped, priceText } from "../campaigns/sentence";
import { percentOfBps } from "../campaigns/sentence-questions";
import { sol4 } from "../entry/amount";
import { RAW_UNIT } from "./copy";
import type { KindName } from "./proof";

/** The chip's names (components/ui/state-chip.tsx). */
export type ChipState = "open" | "closed" | "in_review" | "final" | "paid" | "refunded" | "void" | "contested";

/** 1234567n → "1,234,567", exactly (Sprint 19: the sentence's own grouping, so the two always agree). */
export { grouped };

/**
 * A price campaign's feed symbol ("SOL/USD"), so its values read "$150"; a pool-average campaign's "TICKER/QUOTE" once
 * its pool is read (`poolAsset`, Sprint 43); null on the other kinds.
 */
export const priceAsset = (kind: KindName, feedId: Parameters<typeof bytesToHex>[0], poolAsset: string | null = null) =>
  kind === "price" || kind === "close" ? assetOf(bytesToHex(feedId)) : kind === "average" ? poolAsset : null;

/** A value read or a target, in the units its kind reads; a price with "$" when its feed (`asset`) is in US$. */
export function valueText(kind: KindName, value: bigint, exponent: number, asset: string | null = null): string {
  if (kind === "price" || kind === "close") return priceText(value, exponent, asset);
  if (kind === "average") return poolValueText(value, exponent, asset);
  if (kind === "pool" || kind === "stake" || kind === "curve") return `${sol4(value)} SOL`;
  // Sprint 55: a pool's or a curve's lamports on the wrapped-SOL side are SOL; kind 14's target is a window in seconds.
  if (kind === "damm-fees" || kind === "clmm-fees" || kind === "pepper-curve") return `${sol4(value)} SOL`;
  if (kind === "curve-within") return `${grouped(value)} s`;
  // Sprint 46: a stake share's target and reading are bps of the network's stake.
  if (kind === "stake-share") return `${percentOfBps(value)}%`;
  return grouped(value);
}

/** A value with its unit where the number alone would mislead: "1,000,000 raw units" on a burn, "… liquidity units". */
export const valueWithUnit = (kind: KindName, value: bigint, exponent: number, asset: string | null = null) =>
  RAW_UNIT[kind] ? `${valueText(kind, value, exponent)} ${RAW_UNIT[kind]}` : valueText(kind, value, exponent, asset);

/** The exact raw value, as the account stores it: "8,521,233,806,870 × 10^-8". */
export const rawText = (value: bigint, exponent: number | null) =>
  exponent === null || exponent === 0 ? grouped(value) : `${grouped(value)} × 10^${exponent}`;

export const utc = (unixSeconds: bigint) => formatUtc(unixSeconds);

/** The fields of a local moment. `timeZoneName` cannot be combined with `dateStyle` or `timeStyle`: V8 throws. */
const LOCAL: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
};

/** The visitor's own time, for the moments the page names (rendered in the browser only). */
export function local(unixSeconds: bigint, locale?: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, { ...LOCAL, timeZone }).format(new Date(Number(unixSeconds) * 1_000));
}

/** 7n → "7 s"; 125n → "2 min 5 s"; 3_780n → "1 h 3 min". */
export function ageText(seconds: bigint): string {
  const s = seconds < 0n ? -seconds : seconds;
  if (s < 60n) return `${s} s`;
  if (s < 3_600n) return `${s / 60n} min${s % 60n ? ` ${s % 60n} s` : ""}`;
  return `${s / 3_600n} h${(s % 3_600n) / 60n ? ` ${(s % 3_600n) / 60n} min` : ""}`;
}

/** A countdown from its largest unit, the rest two digits wide: 7n → "7s"; 383_587n → "4d 10h 33m 07s". */
export function countdownText(seconds: bigint): string {
  const s = seconds > 0n ? seconds : 0n;
  const two = (n: bigint) => n.toString().padStart(2, "0");
  const [d, h, m, r] = [s / 86_400n, (s / 3_600n) % 24n, (s / 60n) % 60n, s % 60n];
  if (d > 0n) return `${d}d ${two(h)}h ${two(m)}m ${two(r)}s`;
  if (h > 0n) return `${h}h ${two(m)}m ${two(r)}s`;
  return m > 0n ? `${m}m ${two(r)}s` : `${r}s`;
}

/** A moment as an ISO 8601 string, for a <time>'s machine-readable `dateTime`. */
export const isoOf = (unixSeconds: bigint) => new Date(Number(unixSeconds) * 1_000).toISOString();

/**
 * The SDK's public state as the chip names it; a contested review shows as such, a YES or NO the program settled as a
 * refund (`mode` OneSided or Refund: one side only, or nobody entered) is "Refunded" (2026-11-13), and a Paid campaign
 * is "Result final" until its entries are paid out (the founder's answer 3a, Sprint 12).
 */
export function stateChip(view: PublicView, mode: SettleMode = SettleMode.Unset): ChipState {
  if (view.state === "InReview") return view.contested ? "contested" : "in_review";
  if (view.state === "Paid" && (mode === SettleMode.OneSided || mode === SettleMode.Refund)) return "refunded";
  if (view.state === "Paid" && !view.settled) return "final";
  return ({ Open: "open", Closed: "closed", Paid: "paid", Void: "void" } as const)[view.state];
}

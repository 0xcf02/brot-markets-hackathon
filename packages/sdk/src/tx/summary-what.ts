/**
 * Purpose: what a campaign reads, in words, for the summary of an opening and of anything that names a campaign the
 *          screen read: each kind's question from its bytes, a price target scaled by the feed's exponent when it is
 *          known, Sprint 43's pool-price target in its own Q32.32 units. Moved out of ./summary-brot.ts.
 * Version: 0.0.5 (Sprint 47: kind 19, its Cake; 0.0.4, Sprint 46: kinds 9 and 10's words, a Clock target by its sysvar, a share in bps; 0.0.3, Sprint 44:
 *          kind 6 worded as retired; 0.0.2, catalogue V3: the closing-price kind's words; 0.0.1, Sprint 43: moved here)
 * Sprint:  05 (SDK); the sixth kind; the check-in mirror; 43 (the pool-price kind); 44; 46; 47
 */
import { bytesToHex, type Bytes } from "../read/bytes";
import { sysvarAt } from "../read/chain/clock";
import { Direction, ReaderKind } from "../read/constants";
import { feedSymbol } from "../read/feeds";
import { formatScaled, formatSol } from "../read/format";

export type Target = { kind: ReaderKind; direction: Direction; feedId: Bytes; target: bigint; epoch: bigint };

/** What a campaign reads, in words; a price target scaled by the feed's exponent when it is known. */
export function what(t: Target, metric: string, exponent: number | undefined): string {
  const side = t.direction === Direction.Above ? "at or above" : "at or below";
  if (t.kind === ReaderKind.DbcGraduated) {
    return `DbcGraduated of Meteora curve ${metric}: YES if it completes by the deadline (threshold ${formatSol(t.target)} SOL)`;
  }
  // Sprint 44: kind 6 is retired (no build opens it); a past campaign of it is still named, in the past tense.
  if (t.kind === ReaderKind.CheckinMirror) {
    return `CheckinMirror (retired: no build opens it) of record ${metric}: YES if at least ${t.target} people checked in on the day the deadline closed, as Brot's mirror copied it from mainnet`;
  }
  if (t.kind === ReaderKind.PoolPriceAverage) {
    return `PoolPriceAverage of Raydium CPMM pool ${metric}: YES if the token's average price there, the median of 11 sub-window averages from entries closing to the deadline, is ${side} ${t.target} (Q32.32 quote atoms per token atom)`;
  }
  if (t.kind === ReaderKind.PriceAtClose) {
    return `PriceAtClose: YES if Pyth's first price of ${feedWords(t)}, published at or after the deadline, is ${side} ${targetWords(t, exponent)}`;
  }
  // Sprint 46: the metric account names what the Clock counts; the share is in bps of the cluster's stake.
  if (t.kind === ReaderKind.ClockAtLeast) {
    const on = sysvarAt(metric);
    const what = on === "Clock" ? `slot ${t.target}` : on === "EpochSchedule" ? `the start of epoch ${t.target}` : null;
    if (what) return `ClockAtLeast: YES if the cluster's Clock reaches ${what} by the deadline (${metric})`;
  }
  // Sprint 47: kind 19 reads its Cake, created just before in the same transaction (./summary-cake.ts says what).
  if (t.kind === ReaderKind.CakeAnswer) {
    return `CakeAnswer of Cake ${metric}: two answers, the first if the Cake resolves for it, else the second; the Cake's own creation says what it reads`;
  }
  if (t.kind === ReaderKind.StakeShareAtLeast) {
    return `StakeShareAtLeast of vote account ${metric}: YES if its share of the cluster's stake in epoch ${t.epoch} is at least ${t.target} bps`;
  }
  if (t.kind !== ReaderKind.PriceTouch) {
    const epoch =
      t.kind === ReaderKind.StakePoolTvlAtLeast || t.kind === ReaderKind.StakeAtLeast ? ` in epoch ${t.epoch}` : "";
    return `${ReaderKind[t.kind]} of ${metric}, target ${t.target}${epoch}`;
  }
  return `the price of ${feedWords(t)} ${side} ${targetWords(t, exponent)}`;
}

/** The feed in words: its symbol and the start of its id. */
function feedWords(t: Target): string {
  const hex = bytesToHex(t.feedId);
  return `${feedSymbol(hex) ?? "an unlisted feed"} [feed ${hex.slice(0, 8)}…]`;
}

/** The target scaled by the feed's exponent when it is known, with its raw value. */
function targetWords(t: Target, exponent: number | undefined): string {
  return exponent === undefined
    ? `${t.target} (raw: the feed's exponent was not read)`
    : `${formatScaled(t.target, exponent)} [raw ${t.target}, exponent ${exponent}]`;
}

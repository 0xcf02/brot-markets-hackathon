/**
 * Purpose: what a campaign reads, in words, for the summary of an opening and of anything that names a campaign the
 *          screen read: each kind's question from its bytes, a price target scaled by the feed's exponent when it is
 *          known, Sprint 43's pool-price target in its own Q32.32 units. Moved out of ./summary-brot.ts.
 * Version: 0.0.1 (Sprint 43: moved here, with the pool-price kind's words)
 * Sprint:  05 (SDK); the sixth kind; the check-in mirror; 43 (the pool-price kind)
 */
import { bytesToHex, type Bytes } from "../read/bytes";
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
  if (t.kind === ReaderKind.CheckinMirror) {
    return `CheckinMirror of record ${metric}: YES if at least ${t.target} people check in on the day the deadline closes, as Brot's mirror copies it from mainnet`;
  }
  if (t.kind === ReaderKind.PoolPriceAverage) {
    return `PoolPriceAverage of Raydium CPMM pool ${metric}: YES if the token's average price there, the median of 11 sub-window averages from entries closing to the deadline, is ${side} ${t.target} (Q32.32 quote atoms per token atom)`;
  }
  if (t.kind !== ReaderKind.PriceTouch) {
    const epoch =
      t.kind === ReaderKind.StakePoolTvlAtLeast || t.kind === ReaderKind.StakeAtLeast ? ` in epoch ${t.epoch}` : "";
    return `${ReaderKind[t.kind]} of ${metric}, target ${t.target}${epoch}`;
  }
  const hex = bytesToHex(t.feedId);
  const value =
    exponent === undefined
      ? `${t.target} (raw: the feed's exponent was not read)`
      : `${formatScaled(t.target, exponent)} [raw ${t.target}, exponent ${exponent}]`;
  return `the price of ${feedSymbol(hex) ?? "an unlisted feed"} [feed ${hex.slice(0, 8)}…] ${side} ${value}`;
}

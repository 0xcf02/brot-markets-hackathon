/**
 * Purpose: what a card and the home page's proof panel say about the account a campaign reads, now (the UI overhaul;
 *          the approved prototype's `card-read` and `home-proof`): the value through the SDK's copy of the program's
 *          readers (owner first, then the layout), against the target, with "if read now" (the price's confidence band
 *          on a price campaign, as the program reads it) and the distance in percent for a price. Pure: the fetch is
 *          use-readings.ts. A stake pool shows its total now, not the measured epoch's snapshot, and a validator's
 *          stake shows none (it is a syscall in the measured epoch, not account bytes), as the campaign page does. A
 *          graduation campaign shows the SOL its curve raised, YES once the curve completed in time. A price carries
 *          its publish time, so the home slide knows a later read from a repeated one.
 * Version: 0.2.1 (a price's publish time; 0.2.0, the sixth kind, a Meteora DBC curve)
 * Sprint:  10 (campaign list), in the UI overhaul; the sixth kind's site; outside the roadmap, 2026-11-13
 */
import {
  bandCrossesTarget,
  Direction,
  isRefusal,
  ReaderKind,
  readLockedLiquidity,
  readMint,
  readMirrorDay,
  readPriceUpdate,
  readStakePool,
  type FetchedAccount,
} from "@brot/sdk/read";

import { CAKE_COPY, type Epochs } from "@/features/cake/copy";
import { answerNamesOf, cakeEpochs, cakeOf, cakeSentence, type AnswerNames } from "@/features/cake/view";
import { curveFacts } from "@/features/campaign-page/curve";
import type { KindName } from "@/features/campaign-page/proof";
import type { Card } from "./model";

export const KIND_NAME: Record<string, KindName> = {
  PriceTouch: "price",
  SupplyAtMost: "burn",
  DammV2LockedAtLeast: "lock",
  StakePoolTvlAtLeast: "pool",
  StakeAtLeast: "stake",
  DbcGraduated: "curve",
  CheckinMirror: "checkins",
  PoolPriceAverage: "average",
  PriceAtClose: "close",
  // Sprint 46: kinds 9 and 10 carry no reading on a card (the Clock is no account's bytes; a share is two syscalls).
  ClockAtLeast: "clock",
  StakeShareAtLeast: "stake-share",
  // Sprint 47: kind 19's card reads its Cake for its answers' names and its sentence, not a value.
  CakeAnswer: "cake",
  // Sprint 55: kinds 11 to 15, 17 and 18 carry a counter's value on a card like a lock does; kind 16 has none (a closed reader).
  DammV2FeesAtLeast: "damm-fees",
  AmmLockedLpAtLeast: "amm-locked-lp",
  ClmmFeesAtLeast: "clmm-fees",
  DbcGraduatedWithin: "curve-within",
  PepperGraduated: "pepper-curve",
  KaminoVaultFeesAtLeast: "kamino-vault-fees",
  HubBurnedAtLeast: "hub-burns",
};

export type Reading = {
  value: bigint;
  /** The exponent the value is written with: the price's own, or 0 for whole units and lamports. */
  exponent: number;
  /** What the program would read now, or null when a read now decides nothing (a pool before its epoch). */
  ifReadNow: "YES" | "NO" | null;
  /** A price's publish time (Unix seconds), so a later read is known to be a later update (home live-price.ts). */
  at?: number;
  /** Sprint 47, kind 19: its two answers' names and its sentence, from its Cake (features/cake); no value is read. */
  cake?: { answers: AnswerNames; sentence: string; epochs?: Epochs; kindName?: string };
};

export const kindName = (card: Pick<Card, "kind">): KindName => KIND_NAME[card.kind] ?? "price";

/** "≥" or "≤": the side of the target YES needs. */
export const comparator = (card: Pick<Card, "kind" | "direction">): "≥" | "≤" =>
  card.kind === "SupplyAtMost" || (SIDED.includes(card.kind) && card.direction === "Below") ? "≤" : "≥";

/** The kinds whose target has a side: the price touch, the pool average (Sprint 43) and the closing price (V3). */
const SIDED: readonly string[] = ["PriceTouch", "PoolPriceAverage", "PriceAtClose"];

const verdict = (yes: boolean): "YES" | "NO" => (yes ? "YES" : "NO");

/** The reading of `card` from its metric account, or null when there is none or the bytes are refused. */
export function readingOf(card: Card, account: FetchedAccount | null): Reading | null {
  if (card.kind === "CakeAnswer") {
    const cake = cakeOf({ kind: ReaderKind.CakeAnswer }, account);
    const named = {
      ...{ answers: answerNamesOf(cake), sentence: cakeSentence(cake), epochs: cake ? cakeEpochs(cake) : undefined },
      kindName: CAKE_COPY.kindOf(cake?.format), // Sprint 48 [FD 2026-11-24]: the kind named by its format
    };
    return { value: 0n, exponent: 0, ifReadNow: null, cake: named };
  }
  if (!account || card.target === null) return null;
  const target = card.target;
  try {
    switch (kindName(card)) {
      case "price": {
        const r = readPriceUpdate(account.owner, account.data, card.feedId);
        const direction = card.direction === "Below" ? Direction.Below : Direction.Above;
        const ifReadNow = verdict(bandCrossesTarget(r, direction, target));
        return { value: r.price, exponent: r.exponent, ifReadNow, at: Number(r.publishTime) };
      }
      case "close": {
        // Decided by the price itself at the deadline: "if it closed now".
        const r = readPriceUpdate(account.owner, account.data, card.feedId);
        const yes = card.direction === "Below" ? r.price <= target : r.price >= target;
        return { value: r.price, exponent: r.exponent, ifReadNow: verdict(yes), at: Number(r.publishTime) };
      }
      case "burn": {
        const supply = readMint(account.owner, account.data).supply;
        return { value: supply, exponent: 0, ifReadNow: verdict(supply <= target) };
      }
      case "lock": {
        const locked = readLockedLiquidity(account.owner, account.data);
        return { value: locked, exponent: 0, ifReadNow: verdict(locked >= target) };
      }
      case "pool":
        return { value: readStakePool(account.owner, account.data).totalLamports, exponent: 0, ifReadNow: null };
      case "curve": {
        const curve = curveFacts(account, target);
        // A curve stamped after the deadline completed late: NO (the page, with the chain's clock, uses curveIfReadNow).
        const late = curve.completedAt !== null && card.deadlineAt !== null && curve.completedAt > card.deadlineAt;
        return { value: curve.raised, exponent: 0, ifReadNow: verdict(curve.graduated && !late) };
      }
      case "checkins": {
        if (card.deadlineAt === null) return null;
        const day = readMirrorDay(account.owner, account.data, BigInt(card.deadlineAt));
        const count = BigInt(day.count);
        // NO only once the mirror saw the day end; before it, a count short of the target decides nothing yet.
        const decided = count >= target || day.observedUnix >= BigInt(card.deadlineAt);
        return { value: count, exponent: 0, ifReadNow: decided ? verdict(count >= target) : null };
      }
      default:
        return null;
    }
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** The distance to the target as a share of the value now, for a price: "+17.4%" or "−5.8%". */
export function distanceText(reading: Reading, target: bigint): string | null {
  if (reading.value === 0n) return null;
  const share = (Number(target - reading.value) / Number(reading.value)) * 100;
  return `${share > 0 ? "+" : share < 0 ? "−" : ""}${Math.abs(share).toFixed(1)}%`;
}

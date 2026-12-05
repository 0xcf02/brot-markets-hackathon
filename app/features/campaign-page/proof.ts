/**
 * Purpose: the proof a campaign page shows (BR-23; P1 §4.4): the value read now from the account the campaign reads,
 *          through the SDK's copy of the program's readers (owner first, then the layout), against the target, with
 *          "if read now". On a price campaign, the price facts the join applies: the price and its confidence, its
 *          publish time and posted slot, its age against the campaign's maximum age (30 s floor, Q4), whether a join
 *          would take it (fresh by time and by slot), and the 1% buffer near the target (question 7).
 * Version: 0.2.4 (Sprint 46: the Clock's slot or epoch now, a stake share's measured epoch; 0.2.3, Sprint 44's fix round: the kinds' names, `isFeedKind` and `READER` moved to ./kind-names.ts and
 *          re-exported, the file back under 200 lines; 0.2.2, Sprint 44: every kind named, 9 to 19 by code name and
 *          refused by `kindOf`; 0.2.1, 2026-11-09: the seventh kind, a day's check-in count in Brot's copy; 0.2.0, the
 *          sixth kind: a Meteora DBC curve's raise against its threshold, ./curve.ts)
 * Sprint:  11 (site: campaign page and entry); the sixth kind's site; 44
 */
import {
  bandCrossesTarget,
  type BrotErrorName,
  bytesToHex,
  type Campaign,
  type ChainTime,
  Direction,
  feedLabel,
  feedSymbol,
  type FetchedAccount,
  isRefusal,
  joinBufferRefuses,
  postedWithin,
  ReaderKind,
  readLockedLiquidity,
  readMint,
  readMirrorDay,
  readPriceUpdate,
  readStakePool,
  publishedWithin,
} from "@brot/sdk/read";

import { questionRead } from "./proof-questions";
import { clockCounts } from "../campaigns/sentence-questions";
import { curveFacts, curveIfReadNow, type CurveFacts } from "./curve";
import { isFeedKind, kindOf, type KindName } from "./kind-names";

/** Sprint 44: the site's kinds (names, the feed kinds, each reader's owner and field) live in ./kind-names.ts. */
export { isFeedKind, KIND_OF, kindOf, READER, type KindName } from "./kind-names";

export type PriceFacts = {
  symbol: string | null;
  price: bigint;
  conf: bigint;
  exponent: number;
  publishTime: bigint;
  postedSlot: bigint;
  /** Chain time less the publish time; negative when the update is ahead of the cluster's clock. */
  ageSeconds: bigint;
  maxAge: number;
  /** A join would take this price: published and posted within the campaign's maximum age. */
  fresh: boolean;
  /** The price band is within 1% of the target: joins wait (question 7). */
  tooClose: boolean;
};

export type Proof = {
  kind: KindName;
  account: string;
  value: bigint | null;
  target: bigint;
  comparator: "≥" | "≤";
  /** What the program would record if it read the account now; `null` where a read now decides nothing. */
  ifReadNow: "YES" | "NO" | null;
  /** Why the account cannot be read the way the program reads it: missing, or the reader's refusal. */
  problem: BrotErrorName | "missing" | null;
  price: PriceFacts | null;
  /** The epoch kinds: the epoch whose start is measured. */
  measuredEpoch: bigint | null;
  /** A graduation campaign: the curve's raise against its threshold, its stage and when it completed. */
  curve: CurveFacts | null;
};

const verdict = (yes: boolean): "YES" | "NO" => (yes ? "YES" : "NO");

function priceProof(c: Campaign, metric: FetchedAccount, chain: ChainTime): Partial<Proof> {
  const reading = readPriceUpdate(metric.owner, metric.data, bytesToHex(c.feedId));
  const fresh = publishedWithin(reading, chain.unixTimestamp, c.maxAge) && postedWithin(reading, chain.slot, c.maxAge);
  const symbol = feedSymbol(bytesToHex(c.feedId));
  const price: PriceFacts = {
    symbol: symbol ? feedLabel(symbol) : null,
    price: reading.price,
    conf: reading.conf,
    exponent: reading.exponent,
    publishTime: reading.publishTime,
    postedSlot: reading.postedSlot,
    ageSeconds: chain.unixTimestamp - reading.publishTime,
    maxAge: c.maxAge,
    fresh,
    tooClose: c.kind === ReaderKind.PriceTouch && joinBufferRefuses(c, reading),
  };
  const problem = reading.exponent !== c.priceExponent ? ("PriceExponentChanged" as const) : null;
  return {
    value: reading.price,
    price,
    problem,
    // A closing price decides at the deadline, by the price itself: "if it closed now".
    ifReadNow:
      c.kind === ReaderKind.PriceAtClose
        ? verdict(c.direction === Direction.Below ? reading.price <= c.target : reading.price >= c.target)
        : verdict(bandCrossesTarget(reading, c.direction, c.target)),
  };
}

function read(c: Campaign, kind: KindName, metric: FetchedAccount, chain: ChainTime): Partial<Proof> {
  switch (kind) {
    case "price":
    case "close":
      return priceProof(c, metric, chain);
    case "burn": {
      const supply = readMint(metric.owner, metric.data).supply;
      return { value: supply, ifReadNow: verdict(supply <= c.target) };
    }
    case "lock": {
      const locked = readLockedLiquidity(metric.owner, metric.data);
      return { value: locked, ifReadNow: verdict(locked >= c.target) };
    }
    case "pool": {
      const pool = readStakePool(metric.owner, metric.data);
      // The program reads the snapshot written at the measured epoch's first update; before it, nothing is decided.
      if (pool.lastUpdateEpoch === c.epoch) {
        return { value: pool.lastEpochTotalLamports, ifReadNow: verdict(pool.lastEpochTotalLamports >= c.target) };
      }
      return { value: pool.totalLamports, ifReadNow: null };
    }
    case "curve": {
      const curve = curveFacts(metric, c.target);
      return { value: curve.raised, ifReadNow: curveIfReadNow(curve, c.deadlineAt, chain.unixTimestamp), curve };
    }
    case "checkins": {
      // The day's count in Brot's copy: YES once it reaches the target, NO only once the mirror saw the day end.
      const day = readMirrorDay(metric.owner, metric.data, c.deadlineAt);
      const count = BigInt(day.count);
      const decided = count >= c.target || day.observedUnix >= c.deadlineAt;
      return { value: count, ifReadNow: decided ? verdict(count >= c.target) : null };
    }
    case "clock": {
      // Sprint 46: the Clock is its own reading. YES once reached by the deadline, NO once past it unreached; a target
      // reached and read after it is placed against the deadline by the program alone, so "if read now" says nothing.
      const now = clockCounts(c.metricAccount) === "epoch" ? chain.epoch : chain.slot;
      const [reached, after] = [now >= c.target, chain.unixTimestamp > c.deadlineAt];
      return { value: now, ifReadNow: reached && !after ? "YES" : !reached && after ? "NO" : null };
    }
    default:
      // Sprint 55: the house demonstrations' counters and curves (./proof-questions.ts); the epoch stake is read by a syscall in the
      // measured epoch, not from the vote account's bytes.
      return questionRead(kind, c, metric) ?? { value: null, ifReadNow: null };
  }
}

/** The proof of `campaign` from its metric account as read at `chain` (`null`: the account does not exist). */
export function proofOf(campaign: Campaign, metric: FetchedAccount | null, chain: ChainTime): Proof {
  const kind = kindOf(campaign.kind);
  const base: Proof = {
    kind,
    account: campaign.metricAccount,
    value: null,
    target: campaign.target,
    comparator:
      kind === "burn" || ((isFeedKind(kind) || kind === "average") && campaign.direction === Direction.Below)
        ? "≤"
        : "≥",
    ifReadNow: null,
    problem: metric ? null : "missing",
    price: null,
    measuredEpoch: kind === "pool" || kind === "stake" || kind === "stake-share" ? campaign.epoch : null,
    curve: null,
  };
  if (!metric) return base;
  try {
    return { ...base, ...read(campaign, kind, metric, chain) };
  } catch (error) {
    if (!isRefusal(error)) throw error;
    return { ...base, problem: error.errorName };
  }
}

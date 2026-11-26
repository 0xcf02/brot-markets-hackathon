/**
 * Purpose: a kind 19 Cake as the keeper reads it (QUESTION-FORMATS-SPEC 1.0.3 sections 3.4 and 4.1), pure, held line
 *          by line to the program: which records are missing and where each one's window stands
 *          (`instructions/cakes/record_sources.rs`: a price's `[T, T + price_grace_secs]`, its measure after its
 *          baseline; a stake pool's value only in its epoch, E0 or E1), the two marks in the Cake's reserve (a stale
 *          proof, a changed exponent: `state/cake/access.rs`), and whether `cake_resolve` would decide now
 *          (`instructions/cakes/outcome.rs`'s `judge`, without its money: the backstop, a mark, a lapsed record, or
 *          every record made). The keeper's duties (cake-duty.ts) act only on what these say.
 *          Since Sprint 51, a race's records (a baseline for a percent target, no measure) and its book, and F9's Clock
 *          crossing (race-rules.ts, crossing-rules.ts) shape what is missing and when the Cake is decidable.
 * Version: 0.4.0 (Sprint 51: a race, F9; 0.3.0, Sprint 50's fix round: a curve's stamp, question 68; 0.2.0, Sprint 50, pass 2: a level price has no baseline and the Clock is recorded in its epochs; 0.1.1: a
 *          source the keeper does not record is never due)
 * Sprint:  47 (lane qs: the Cake and kind 19); 50; 51
 */
import { CakeState, DEVNET_FEEDS, Format, QUESTION_CONSTANTS, SubjectSource, type Cake } from "@brot/sdk/read";

/** A record's kind, as `cake_record`'s `what`: the baseline (0) or the measure (1). */
export type What = 0 | 1;
export const BASELINE: What = 0;
export const MEASURE: What = 1;

/** Kind 19, `CakeAnswer`. */
export const CAKE_KIND = 19;

/** The record's bit in `recorded` and in the two marks: `2 × subject` the baseline, `+ 1` the measure. */
export const bit = (subject: number, what: What): number => 2 ** (2 * subject + what);

export const isPriceSource = (source: number) => source === SubjectSource.PythPrice;
export const isClockSource = (source: number) => source === SubjectSource.Clock;
/** A DBC curve's graduation (question 68): recorded as a stamp, the measure, `what` 2; it has no baseline. */
export const isStampSource = (source: number) => source === SubjectSource.DbcGraduation;
export const isPoolSource = (source: number) =>
  source === SubjectSource.StakePoolYield || source === SubjectSource.StakePoolSize;

/** Where a missing record's window stands now. */
export type Window = "due" | "later" | "lapsed";

/** One missing record: a price's moment and the end of its grace, or a pool's epoch. */
export type Missing = {
  subject: number;
  what: What;
  source: number;
  window: Window;
  /** A price record: its moment (`opens_at` or `deadline_at`) and the last second of its grace. */
  at?: bigint;
  lastAt?: bigint;
  /** A pool record: its epoch (E0 or E1) and the pool read. */
  epoch?: bigint;
  pool?: string;
  feedId?: Uint8Array;
};

const u32At = (bytes: ArrayLike<number>, at: number) =>
  ((bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16) | ((bytes[at + 3] ?? 0) << 24)) >>> 0;

/** The reserve's two masks (its first 8 bytes): stale price records, and measures in another exponent. */
export function marks(cake: Pick<Cake, "reserved">): { stale: number; exponentChanged: number } {
  return { stale: u32At(cake.reserved, 0), exponentChanged: u32At(cake.reserved, 4) };
}

const has = (mask: number, b: number) => Math.floor(mask / b) % 2 === 1;

/** Every record the Cake still lacks, in subject order, each baseline before its measure. */
export function missingRecords(cake: Cake, now: bigint, epoch: bigint, pot = false): Missing[] {
  const out: Missing[] = [];
  const count = Math.min(cake.subjectCount, cake.subjects.length);
  for (let i = 0; i < count; i++) {
    const subject = cake.subjects[i]!;
    for (const what of [BASELINE, MEASURE] as const) {
      if (has(cake.recorded, bit(i, what))) continue;
      // Sprint 51: a race's price has no measure (its touch is optional, found by race-duty.ts) and a baseline only for a
      // percent target (`field` 1); F9's Clock subject is one crossing record, `crossingDue` below.
      if (
        pot &&
        cake.format === Format.Race &&
        isPriceSource(subject.source) &&
        (what === MEASURE || subject.field !== 1)
      )
        continue;
      if (pot && cake.format === Format.When && isClockSource(subject.source)) continue;
      // F5 on a price is a level: no baseline is recorded (the program refuses one), only the measure at the deadline.
      const level = isPriceSource(subject.source) && cake.format === Format.Ranges;
      // A stamp is a pot's: a kind 19 Cake's `cake_record` what 2 is `InstructionNotBuilt`, so a curve there stays never due.
      const stamp = pot && isStampSource(subject.source);
      if (what === BASELINE && (level || stamp)) continue;
      if (stamp) {
        // A stamp is the curve's own `finish_curve_timestamp`, at or before the deadline, posted inside the price grace after
        // it (instructions/interface.rs, 60); a curve that never graduated has none, and the Cake is decided once the grace ends.
        const at = cake.content.deadlineAt;
        const lastAt = at + BigInt(cake.priceGraceSecs);
        const window: Window = now > lastAt ? "lapsed" : now < at ? "later" : "due";
        out.push({ subject: i, what, source: subject.source, window, at, lastAt });
        continue;
      }
      if (isPriceSource(subject.source)) {
        const at = what === BASELINE ? cake.content.opensAt : cake.content.deadlineAt;
        const lastAt = at + BigInt(cake.priceGraceSecs);
        const baselineMissing = what === MEASURE && !level && !has(cake.recorded, bit(i, BASELINE));
        const window: Window = now > lastAt ? "lapsed" : now < at || baselineMissing ? "later" : "due";
        out.push({
          subject: i,
          what,
          source: subject.source,
          window,
          at,
          lastAt,
          feedId: subject.feedId as Uint8Array,
        });
      } else if (!isPoolSource(subject.source) && !isClockSource(subject.source)) {
        // Sprint 50: a pot's Cake may read a counter (lane qp's records `what` 3 and 4, not built): the keeper records
        // prices, stake pools, the Clock and a curve's stamp only, so such a record is never due. The keeper tries `cake_resolve` past the
        // 30-day limit, but `judge_pot` answers `InstructionNotBuilt` for a source it does not decide before it reads
        // that limit (lane qp's, question 68's), so such a Cake is not resolved by anyone yet: its retry is every 6 hours.
        out.push({ subject: i, what, source: subject.source, window: "later" });
      } else {
        // A pool's value, or the Clock (F5, spec 6.5): the baseline in epoch E, the measure in E + 1, each inside its epoch.
        const e = what === BASELINE ? cake.content.epochStart : cake.content.epochEnd;
        const window: Window = epoch > e ? "lapsed" : epoch < e ? "later" : "due";
        const pool = isPoolSource(subject.source) ? { pool: subject.account } : {};
        out.push({ subject: i, what, source: subject.source, window, epoch: e, ...pool });
      }
    }
  }
  return out;
}

/**
 * Whether `cake_resolve` would decide now (`judge` is not `NotYet`): the 30-day backstop, a stale or changed-exponent
 * mark, a missing record whose window has passed, or every record made. A Cake that is not `Open` is decided already.
 */
export function cakeDecidable(
  cake: Cake,
  now: bigint,
  epoch: bigint,
  pot = false,
  slot: bigint | null = null,
): boolean {
  if (cake.state !== CakeState.Open) return false;
  if (now > cake.content.deadlineAt + BigInt(QUESTION_CONSTANTS.CAKE_RESOLVE_LIMIT_SECS)) return true;
  // Sprint 51, held to lane qp's `pot_race.rs` and `pot_when.rs` (`bfd1f538`): a race and F9 on the Clock have verdicts of their own.
  if (pot && cake.format === Format.Race) return raceDecidable(cake, now);
  if (pot && cake.format === Format.When && isClockSource(cake.subjects[0]?.source ?? -1))
    return crossingDecidable(cake, now, epoch, slot);
  const m = marks(cake);
  if (m.stale !== 0 || m.exponentChanged !== 0) return true;
  const missing = missingRecords(cake, now, epoch, pot);
  return missing.length === 0 || missing.some((r) => r.window === "lapsed");
}

/**
 * A race's verdict is not "not yet" (`pot_race.rs` `judge`): a stale percent baseline voids at once (`StaleFeed`), a missing one
 * once its grace has passed (`MissedWindow`) and waits inside it; then the book: `now` before `book_closes_at` is not yet.
 */
export function raceDecidable(cake: Cake, now: bigint): boolean {
  const first = cake.subjects[0];
  let waiting = false;
  if (first && isPriceSource(first.source) && first.field === 1) {
    const last = cake.content.opensAt + BigInt(cake.priceGraceSecs);
    for (let i = 0; i < Math.min(cake.subjectCount, cake.subjects.length); i++) {
      if (has(marks(cake).stale, bit(i, BASELINE))) return true;
      if (has(cake.recorded, bit(i, BASELINE))) continue;
      if (now > last) return true;
      waiting = true;
    }
  }
  return !waiting && now >= cake.bookClosesAt;
}

/**
 * F9 on the Clock (`pot_when.rs` `judge`): a recorded crossing decides; with none, a target not reached is "not by the deadline"
 * at the deadline, and one reached is a missed window once its record's window is over (the epoch after, a slot the Clock's grace
 * after the deadline). The slot is the cycle's; without it, only the end of the grace is certain.
 */
export function crossingDecidable(cake: Cake, now: bigint, epoch: bigint, slot: bigint | null): boolean {
  if (has(cake.recorded, bit(0, MEASURE))) return true;
  const [deadline, byEpoch] = [cake.content.deadlineAt, cake.subjects[0]?.field === 1];
  const reached = byEpoch ? epoch >= cake.content.epochStart : slot === null ? null : slot >= cake.content.threshold;
  if (reached === false) return now >= deadline;
  if (reached === true && byEpoch) return epoch > cake.content.epochStart;
  return now > deadline + BigInt(cake.counterGraceSecs);
}

/** The stake pools a Cake reads, each once, in subject order. */
export function poolsOf(cake: Cake): string[] {
  const count = Math.min(cake.subjectCount, cake.subjects.length);
  return [
    ...new Set(
      cake.subjects
        .slice(0, count)
        .filter((s) => isPoolSource(s.source))
        .map((s) => s.account),
    ),
  ];
}

/** The epochs in which the keeper keeps a Cake's pools updated (section 3.4): E0 − 1 to E1, both included. */
export function poolEpochs(cake: Cake): { from: bigint; to: bigint } | null {
  if (poolsOf(cake).length === 0) return null;
  const e0 = cake.content.epochStart;
  return { from: e0 > 0n ? e0 - 1n : 0n, to: cake.content.epochEnd };
}

/** A house demonstration's Cake (section 7.9): no Crumbs, no ranking, no My wins. */
export const isHouseDemo = (cake: Pick<Cake, "flags">) => (cake.flags & QUESTION_CONSTANTS.CAKE_FLAG_HOUSE_DEMO) !== 0;

/** Hex of a feed id, lower case, no prefix (Hermes' and the SDK's form). */
export const feedHex = (feedId: ArrayLike<number>) =>
  Array.from(feedId, (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The devnet build's recordable price feeds (`feeds/index.rs`'s `RECORDABLE`, lane qp's fix round at `27c3e70f`): the
 * devnet list's indexes 0, 1, 2, 3, 4, 5, 9, 12 and 17 (BTC, ETH, PYTH, SOL, USDC, USDT, WBTC, JITOSOL, XAU), the
 * feeds Brot's key fetches from Pyth's service. The keeper names no other.
 */
export const RECORDABLE_DEVNET_INDEXES = [0, 1, 2, 3, 4, 5, 9, 12, 17] as const;
export const recordableDevnetFeeds = (): ReadonlySet<string> =>
  new Set(RECORDABLE_DEVNET_INDEXES.map((i) => DEVNET_FEEDS[i]![0].replace(/^0x/, "").toLowerCase()));

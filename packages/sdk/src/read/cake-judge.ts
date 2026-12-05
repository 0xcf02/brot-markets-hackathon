/**
 * Purpose: the void `cake_resolve` would record on a Cake now (instructions/cakes/outcome.rs `judge` and `lapsed`,
 *          QUESTION-FORMATS-SPEC 1.0.3 section 3.4), for the cancel line (the fix round's item 8): a voided Cake's
 *          reason; on an open one, in `judge`'s order, the 30-day backstop (`MissedWindow`), a stale price record
 *          (`StaleFeed`), a changed exponent (`ExponentChanged`), and a record whose window has lapsed (a price's grace
 *          after its moment, a counter's after the deadline, a pool's epoch passed: `MissedWindow`). `null` when it gives no void it can tell yet.
 *          Sprint 52 (part B): a pot's race on prices (`cakes/pot_race.rs` `judge`, `cakes/record_live.rs` `verdict`) and a typed
 *          guess's measure at or below zero (`cakes/pot_outcome.rs`), each in its own function, `raceVoidNow` and `guessVoidNow`.
 * Version: 0.3.1 (the Sprint 54 train's fix round: `cakeLapsed` has the counter arm; 0.3.0, Sprint 53: the guess's measure after the marks and the records, a level format's baseline not waited for; 0.2.0, Sprint 52: the race's liveness rows and the guess's non-positive measure; 0.1.0)
 * Sprint:  47 (lane qw, the fix round; tests/sdk/rust-bodies-pinned-47.ts pins `judge` and `lapsed`); 52; 53
 *
 * `judge`'s last arm (every record made, a ratio no value: `UnreadableAccount`) is not mirrored: it is an outside cause on a
 * wallet's campaign, which keeps the fee either way, so the cancel line never depends on it; on a house campaign it is a house
 * failure (D54-13) but that campaign holds no opening fee, so the line is never shown there (`cancelKeepsReturnedFee`).
 */
import type { Cake } from "../idl/generated/accounts";
import { CakeState, Format, SubjectSource, VoidReason } from "../idl/generated/types";
import { cakeLiveness, cakeMarks, hasBit, recordBit, usedSubjects } from "./cake";
import { ledgerLapsed } from "./ledger-outcome";

/** `CAKE_RESOLVE_LIMIT_SECS` (constants/questions.rs): 30 days after the deadline, the backstop voids. */
export const CAKE_RESOLVE_LIMIT_SECS = 2_592_000n;

type Judged = Pick<
  Cake,
  | "state"
  | "voidReason"
  | "reserved"
  | "content"
  | "subjects"
  | "subjectCount"
  | "recorded"
  | "priceGraceSecs"
  | "counterGraceSecs"
> &
  Partial<Pick<Cake, "format" | "records" | "bookClosesAt">>;

/** `counters::is_counter`: the two pools' fee counters and a Kamino vault's cumulative fees (sources 6, 8 and 11). */
const isCounter = (source: number) =>
  source === SubjectSource.DammV2Fees || source === SubjectSource.ClmmFees || source === SubjectSource.KaminoVaultFees;

/**
 * `lapsed`: whether a missing record's window has passed at `now`, in `epoch`. A counter's baseline is read at birth and never
 * lapses; its measure's window closes `counterGraceSecs` after the deadline (Sprint 54: the train's delta red team, L1).
 */
export function cakeLapsed(
  cake: Pick<Cake, "content" | "priceGraceSecs" | "counterGraceSecs"> & Partial<Pick<Cake, "records">>,
  source: number,
  what: "baseline" | "measure",
  now: bigint,
  epoch: bigint,
) {
  // Sprint 55: an R3 Cake's baseline is written at birth; its measure lapses with the Clock record's window, then the post's. A Cake passed
  // without its records cannot be told which window it is in: it is not called lapsed (the fix round's F5; as `raceVoidNow` does).
  if (source === SubjectSource.Ledger)
    return what === "measure" && cake.records !== undefined && ledgerLapsed({ ...cake, records: cake.records }, now);
  if (isCounter(source)) return what === "measure" && now >= cake.content.deadlineAt + BigInt(cake.counterGraceSecs);
  if (source === SubjectSource.PythPrice) {
    const at = what === "baseline" ? cake.content.opensAt : cake.content.deadlineAt;
    return now > at + BigInt(cake.priceGraceSecs);
  }
  return epoch > (what === "baseline" ? cake.content.epochStart : cake.content.epochEnd);
}

/** Whether a race is on percent targets (`pot_race::percent`): its first subject a price read as a percent. */
const percentRace = (cake: Judged): boolean => {
  const first = usedSubjects(cake)[0];
  return first?.source === SubjectSource.PythPrice && first.field === 1;
};

/**
 * What a pot's race on prices voids as at `now` (`pot_race::judge`, in its order; `null` for a wait or for "none"/a decided race): the
 * backstop; a percent race's baseline stale, at or below zero (`StaleFeed`, a technical failure) or missed; then, with the touch book
 * closed and NO touch recorded, each price subject's liveness at the deadline: a stale record `StaleFeed`, a changed exponent
 * `ExponentChanged`, one never made once the grace after the deadline has passed `MissedWindow`; a void in any subject outranks a wait in
 * another. A race with a touch is decided by its book and needs no liveness: "none" is paid only when every price subject is made.
 */
export function raceVoidNow(cake: Judged, now: bigint): VoidReason | null {
  if (cake.format !== Format.Race || cake.state !== CakeState.Open) return null;
  if (now > cake.content.deadlineAt + CAKE_RESOLVE_LIMIT_SECS) return VoidReason.MissedWindow;
  // A Cake passed without its records or its book's close cannot be judged: no void is invented for it (Sprint 53, red team L10).
  if (cake.records === undefined || cake.bookClosesAt === undefined) return null;
  const subjects = usedSubjects(cake);
  let waiting = false;
  if (percentRace(cake)) {
    const last = cake.content.opensAt + BigInt(cake.priceGraceSecs);
    for (const [i] of subjects.entries()) {
      const bit = recordBit(i, "baseline");
      if (hasBit(cakeMarks(cake).stale, bit)) return VoidReason.StaleFeed;
      if (hasBit(cake.recorded, bit)) {
        if (cake.records[i]!.baseline <= 0n) return VoidReason.StaleFeed;
      } else if (now > last) return VoidReason.MissedWindow;
      else waiting = true;
    }
  }
  if (waiting || now < cake.bookClosesAt) return null;
  const touched = subjects.some(
    (_, i) => hasBit(cake.recorded, recordBit(i, "measure")) && (cake.records?.[i]?.eventAt ?? 0n) !== 0n,
  );
  if (touched || subjects[0]?.source !== SubjectSource.PythPrice) return null;
  const live = cakeLiveness(cake);
  const last = cake.content.deadlineAt + BigInt(cake.priceGraceSecs);
  for (const i of subjects.keys()) {
    const bit = (1 << i) >>> 0;
    if (hasBit(live.stale, bit)) return VoidReason.StaleFeed;
    if (hasBit(live.exponentChanged, bit)) return VoidReason.ExponentChanged;
    if (!hasBit(live.made, bit) && now > last) return VoidReason.MissedWindow;
  }
  return null;
}

/** Whether the Cake's format reads a level, not a change (`judge_pot`'s `level`): F5 and F7 have no baseline on a price. */
const levelFormat = (cake: Judged): boolean => cake.format === Format.Ranges || cake.format === Format.Guess;

/**
 * A typed guess's measure is read by its subject's own source (`guess_measure_readable`, Sprint 53 delta red team L4): a price at or below
 * zero is `StaleFeed` (everything back, the fee included); any other source's value is a quantity, zero is a true one (a pool that earned
 * no fees) and only a negative one is `UnreadableAccount` (the outside cause). A Cake with no used subject reads as a price, as the program does.
 */
export function guessVoidNow(cake: Judged): VoidReason | null {
  if (cake.format !== Format.Guess || cake.state !== CakeState.Open) return null;
  if (!hasBit(cake.recorded, recordBit(0, "measure"))) return null;
  const measure = cake.records?.[0]?.measure ?? 1n;
  const first = usedSubjects(cake)[0];
  const priced = first === undefined || first.source === SubjectSource.PythPrice;
  if (priced && measure <= 0n) return VoidReason.StaleFeed;
  return measure < 0n ? VoidReason.UnreadableAccount : null;
}

/** The void the Cake gives its campaign if resolved at `now` in `epoch`, or `null` (`judge`'s void arms). */
export function cakeVoidNow(cake: Judged, now: bigint, epoch: bigint): VoidReason | null {
  if (cake.state === CakeState.Void) return cake.voidReason;
  if (cake.state !== CakeState.Open) return null;
  if (now > cake.content.deadlineAt + CAKE_RESOLVE_LIMIT_SECS) return VoidReason.MissedWindow;
  if (cake.format === Format.Race) return raceVoidNow(cake, now);
  const marks = cakeMarks(cake);
  if (marks.stale !== 0) return VoidReason.StaleFeed;
  if (marks.exponentChanged !== 0) return VoidReason.ExponentChanged;
  for (const [i, s] of usedSubjects(cake).entries()) {
    for (const what of ["baseline", "measure"] as const) {
      if (hasBit(cake.recorded, recordBit(i, what))) continue;
      // A level format (F5, F7) on a price has no baseline: only its measure is waited for (`judge_pot`).
      if (what === "baseline" && s.source === SubjectSource.PythPrice && levelFormat(cake)) continue;
      if (cakeLapsed(cake, s.source, what, now, epoch)) return VoidReason.MissedWindow;
    }
  }
  // A typed guess's measure at or below zero comes last, once every record is made, as in `judge_pot` (Sprint 53, red team L1): a stale
  // mark, a changed exponent or a lapsed record outranks it.
  return guessVoidNow(cake);
}

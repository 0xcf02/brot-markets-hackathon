/**
 * Purpose: an R3 Cake's result and its windows as pure functions of the Cake (QUESTION-FORMATS-SPEC 1.0.8 sections 3.4, 6.2, 6.3 and 8.3;
 *          Sprint 55, questions 107, 108, 112 and 121): when the deadline's Clock record is made, when a measure that is not posted has lapsed,
 *          and the answer the posted totals give. Mirrors programs/brot-markets/src/instructions/cakes/ledger_outcome.rs (`clock_made`,
 *          `lapsed`, `decide`); tests/sdk/rust-bodies-pinned-55b.ts pins each body and tests/sdk/ledger-parity.test.ts holds them to the binary.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * The posted total of subject `i` is `records[i].measure` (the baseline is zero). A duel (107): group 0's total less group 1's reaches `min_gap`
 * when `order_desc` is false, group 1's less group 0's when it is true; a tie or a short lead is NO. F2 on the lead (108): the lead reaches
 * `min_gap`. F2 on a sum (112, 121): the total reaches the line. A value past an i128 is no answer (`null`: `UnreadableAccount`).
 */
import type { Cake } from "../idl/generated/accounts";
import { usedSubjects } from "./cake";
import { LEDGER_RULE } from "./ledger";
import { Format } from "../idl/generated/types";

const I128_MAX = (1n << 127n) - 1n;
const I128_MIN = -(1n << 127n);
const inRange = (v: bigint): bigint | null => (v >= I128_MIN && v <= I128_MAX ? v : null);

/** Where an R3 post's three facts lie in the Cake's reserve (`state/cake/ledger.rs`: `POSTED_AT`, `CROSSING_SLOT_AT`, `DATA_HASH_AT`). */
export const CAKE_LEDGER_AT = { posted: 20, crossingSlot: 24, dataHash: 32 } as const;

/** What `ledger_post` kept in the Cake's reserve (`ledger_posted`, `crossing_slot`, `data_hash`): zero before the post. */
export function ledgerPostOf(cake: Pick<Cake, "reserved">) {
  const r = Uint8Array.from(cake.reserved);
  const view = new DataView(r.buffer, r.byteOffset, r.byteLength);
  return {
    posted: (r[CAKE_LEDGER_AT.posted] ?? 0) !== 0,
    crossingSlot:
      r.length >= CAKE_LEDGER_AT.crossingSlot + 8 ? view.getBigUint64(CAKE_LEDGER_AT.crossingSlot, true) : 0n,
    dataHash: r.slice(CAKE_LEDGER_AT.dataHash, CAKE_LEDGER_AT.dataHash + 32),
  };
}

/** `clock_made`: the deadline's Clock record is made when subject 0 has a `measure_slot` (it is written for every subject at once). */
export const ledgerClockMade = (cake: Pick<Cake, "records">): boolean => (cake.records[0]?.measureSlot ?? 0n) !== 0n;

/**
 * `lapsed`: whether a measure that is not posted has lapsed at `now`: with the Clock record made, a price grace after the deadline (that instant
 * included); without it, a counter grace after the deadline (that instant excluded). The Cake's `records` are required: without them the Clock
 * record cannot be told made or not, and the wrong window would be read (the fix round's F5, L4).
 */
export function ledgerLapsed(
  cake: Pick<Cake, "content" | "priceGraceSecs" | "counterGraceSecs" | "records">,
  now: bigint,
): boolean {
  const deadline = cake.content.deadlineAt;
  return ledgerClockMade(cake)
    ? now > deadline + BigInt(cake.priceGraceSecs)
    : now >= deadline + BigInt(cake.counterGraceSecs);
}

/** `decide`: YES (`true`), NO, or `null` for an overflow (module documentation). */
export function ledgerDecide(
  cake: Pick<Cake, "format" | "content" | "subjects" | "subjectCount" | "records">,
): boolean | null {
  const used = usedSubjects(cake);
  const total = (group: number): bigint | null => {
    const at = used.findIndex((s) => s.group === group);
    return at < 0 ? null : (cake.records[at]?.measure ?? null);
  };
  const gap = cake.content.minGap;
  if (cake.format === Format.Duel) {
    const [a, b] = [total(0), total(1)];
    if (a === null || b === null) return null;
    const lead = inRange(a - b);
    if (lead === null) return null;
    const read = cake.content.orderDesc ? inRange(-lead) : lead;
    return read === null ? null : read >= gap;
  }
  const first = used[0];
  if (first === undefined) return null;
  const bar = first.field === LEDGER_RULE.lead ? gap : cake.content.line;
  const own = total(0);
  return own === null ? null : own >= bar;
}

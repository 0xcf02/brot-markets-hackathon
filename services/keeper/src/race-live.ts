/**
 * Purpose: a race's LIVENESS record at its deadline (Sprint 52's fix round, decision 10, red team RT item 11; lane qp's interface, PART B,
 *          `afc776c3`; QUESTION-FORMATS-SPEC 1.0.5 section 6.8), pure rules and the instruction. A race on Pyth prices with NO recorded touch no
 *          longer resolves "none" by itself: "none" needs, for EVERY price subject, a `cake_record` of `what` 5 carrying K8's proof of the
 *          feed's FIRST update at or after the deadline (the same proof a measure at the deadline needs), sent by anyone inside
 *          `[deadline, deadline + price_grace_secs]`. Without it `cake_resolve` is `NotResolvableYet` while the grace runs and
 *          `Void(MissedWindow)` after it, a technical failure that returns everything: so a race that voids for lack of the records is the
 *          KEEPER'S failure. The record writes three u32 masks in the Cake's reserve (bit `i` for subject `i`): `live_made` at reserve 8,
 *          `live_stale` at 12 and `live_exponent` at 16 (not `recorded`, not `info_at`: a decoder that reads those sees nothing of it).
 *          The duty is the price records' own (cake-moments.ts): `liveMissing` adds one entry per subject whose liveness is missing to
 *          the Cake's missing records, so the moment's proofs are posted once, each record lands alone, and the back-offs and alerts
 *          (`cake_grace_ending` early, ending and spent, `cake_feed_unfetchable`) are the price records'. A percent race's liveness waits for its
 *          subject's baseline (the program refuses it before). A race with a touch needs none. `liveKnown` is the verdict's side: whether
 *          `cake_resolve` of a no-touch race can decide now (every subject made, a stale or changed-exponent mark, or the grace over).
 *          The instruction is built by the Codama client directly (the SDK's `buildCakeRecord` has no `liveness` word yet: lane qw's, asked
 *          for in `s52-qs-needs-from-qw.txt`); swap it for the builder when it lands.
 * Version: 0.1.0
 * Sprint:  52 (lane qs: the fix round)
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";
import { CakeState, Format, potCakeAddress, type Cake } from "@brot/sdk/read";

import { getCakeRecordInstruction } from "../../../packages/sdk/src/idl/generated/instructions";
import { bit, isPriceSource, type Missing } from "./cake-rules";
import { isPercent, priceSubjects } from "./race-rules";

/** `cake_record`'s `what` of a liveness record. */
export const LIVE = 5;

const u32At = (b: ArrayLike<number>, at: number) =>
  ((b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16) | ((b[at + 3] ?? 0) << 24)) >>> 0;
const has = (mask: number, i: number) => ((mask >>> i) & 1) === 1;

/** The Cake's three liveness masks (reserve 8, 12 and 16): made, stale (a record published over 60 s after the deadline), exponent changed. */
export const liveMarks = (cake: Pick<Cake, "reserved">) => ({
  made: u32At(cake.reserved, 8),
  stale: u32At(cake.reserved, 12),
  exponent: u32At(cake.reserved, 16),
});

/** A race pot's Cake on Pyth prices with no touch recorded: its "none" needs liveness. */
const onPrices = (cake: Cake) =>
  cake.format === Format.Race && cake.infoAt === 0n && isPriceSource(cake.subjects[0]?.source ?? -1);

/** The liveness records a race still lacks, as missing records of `what` 5 at the deadline (windows as `missingRecords`'s). */
export function liveMissing(cake: Cake, now: bigint, pot: boolean): Missing[] {
  if (!pot || cake.state !== CakeState.Open || !onPrices(cake)) return [];
  const [at, made] = [cake.content.deadlineAt, liveMarks(cake).made];
  const lastAt = at + BigInt(cake.priceGraceSecs);
  return priceSubjects(cake)
    .filter((i) => !has(made, i))
    .map((i): Missing => {
      // A percent subject's baseline writes the exponent the proof is held to: the program refuses a liveness before it.
      const waits = isPercent(cake, i) && Math.floor(cake.recorded / bit(i, 0)) % 2 === 0;
      const window = now > lastAt ? "lapsed" : now < at || waits ? "later" : "due";
      const s = cake.subjects[i]!;
      return { subject: i, what: LIVE, source: s.source, window, at, lastAt, feedId: s.feedId as Uint8Array };
    });
}

/**
 * Whether `cake_resolve` of a race whose book is closed can decide now as far as liveness goes: a touch decides by its book; else every
 * subject made, a stale or changed-exponent mark (the void waits for the book's close, which the caller has seen), or the grace over
 * (`MissedWindow`). A race not on prices has none of it.
 */
export function liveKnown(cake: Cake, now: bigint): boolean {
  if (!onPrices(cake)) return true;
  const [m, subjects] = [liveMarks(cake), priceSubjects(cake)];
  if (subjects.some((i) => has(m.stale, i) || has(m.exponent, i))) return true;
  if (subjects.every((i) => has(m.made, i))) return true;
  return now > cake.content.deadlineAt + BigInt(cake.priceGraceSecs);
}

/** `cake_record` `what` 5 for one subject with its posted proof: anyone sends it, top level, never paused. */
export async function cakeLiveIx(cake: Address, owner: Address, subject: number, proof: Address): Promise<Instruction> {
  const ix = getCakeRecordInstruction({ cake, owner, what: LIVE, subjects: 1 << subject, at: 0n });
  if ((await potCakeAddress(owner)) !== cake) throw new Error(`the Cake ${cake} is not pot ${owner}'s Cake`);
  return { ...ix, accounts: [...(ix.accounts ?? []), { address: proof, role: AccountRole.READONLY }] };
}

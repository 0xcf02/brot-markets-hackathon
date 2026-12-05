/**
 * Purpose: `ledger_post`'s refusals (instruction 62, QUESTION-FORMATS-SPEC 1.0.8 sections 4.4, 5.1 and 8.3; Sprint 55) as the program applies them, in its
 *          order, for the poster's preview before it signs: `LedgerRules` loaded and its poster the signer (`NotLedgerPoster`), the Cake a ledger Cake
 *          (`LedgerRuleNotAllowed`), open (`CakeNotOpen`) and not posted (`LedgerAlreadyPosted`), the rule the Cake's and still on the allowlist in
 *          its slot (`LedgerRuleNotAllowed`), the time (the Clock record made, no later than a price grace after the deadline: `LedgerPostOutOfTime`), the
 *          range (`LedgerRangeMismatch`), the form (`BadInstructionData`), the totals (`LedgerTotalInvalid`) and the crossing (`LedgerCrossingInvalid`).
 *          Mirrors programs/brot-markets/src/instructions/cakes/ledger_post.rs and ledger_post_rules.rs (`slot_of`, `rule_matches`, `in_time`,
 *          `range_matches`, `well_formed`, `totals_fit`, `crossing_agrees`); tests/sdk/rust-bodies-pinned-55b.ts pins each body.
 * Version: 0.1.0
 * Sprint:  55 (lane qw, Part B)
 *
 * The program checks the post against the Cake and the arguments only; whether the numbers are the ledger's is the review's and the contest's. A post
 * is made only from a summary whose whole-range `verify --rpc` passed on a second provider (services/ledger-count/README.md), never from files alone.
 */
import type { Cake } from "../../idl/generated/accounts";
import { CakeState } from "../../idl/generated/types";
import { AccountRefused, type RawAccount } from "../accounts";
import { allZero, bytesEqual } from "../bytes";
import { decodeLedgerRules } from "../accounts-questions";
import { refuse } from "../errors";
import { ledgerAllows, ledgerPoster, LEDGER_RULE } from "../ledger";
import { ledgerClockMade, ledgerPostOf } from "../ledger-outcome";
import { QUESTION_CONSTANTS } from "../questions-constants";
import { usedSubjects } from "../cake";

/** `LedgerPostArgs`' 129 bytes as the program names them (`totals` in the Cake's subject order, the second zero on a one-subject Cake). */
export type LedgerPostArgs = {
  ruleHash: Uint8Array;
  fromSlot: bigint;
  toSlot: bigint;
  totals: readonly [bigint, bigint];
  crossed: boolean;
  crossingSlot: bigint;
  crossingTime: bigint;
  dataHash: Uint8Array;
};

/** `slot_of`: the Cake's rule slot, its first subject's `field`. */
export const ledgerSlotOf = (cake: Pick<Cake, "subjects" | "subjectCount">): number =>
  usedSubjects(cake)[0]?.field ?? 0;

/** `in_time`: the Clock record is made and `now` is no later than a price grace after the deadline, both included. */
export function ledgerInTime(cake: Pick<Cake, "content" | "priceGraceSecs" | "records">, now: bigint): boolean {
  return ledgerClockMade(cake) && now <= cake.content.deadlineAt + BigInt(cake.priceGraceSecs);
}

/** `range_matches`: from the creating slot to the deadline's Clock record. */
export const ledgerRangeMatches = (cake: Pick<Cake, "createdSlot" | "records">, a: LedgerPostArgs): boolean =>
  a.fromSlot === cake.createdSlot && a.toSlot === (cake.records[0]?.measureSlot ?? 0n);

/** `totals_fit`: none for a subject the Cake lacks, and a sum is never below zero (only the lead can be). */
export function ledgerTotalsFit(cake: Pick<Cake, "subjects" | "subjectCount">, a: LedgerPostArgs): boolean {
  const sum = ledgerSlotOf(cake) !== LEDGER_RULE.lead;
  return a.totals.every((t, i) => (i < cake.subjectCount ? !sum || t >= 0n : t === 0n));
}

/**
 * `crossing_agrees`: only a sum with a line can cross, it crosses exactly when the total reaches the line, at a slot inside the range and a time
 * inside the question's own interval (from its creation to the deadline's Clock record).
 */
export function ledgerCrossingAgrees(
  cake: Pick<Cake, "subjects" | "subjectCount" | "content" | "createdAt" | "records">,
  a: LedgerPostArgs,
): boolean {
  const slot = ledgerSlotOf(cake);
  const sum = slot === LEDGER_RULE.burnedFees || slot === LEDGER_RULE.transactions;
  const reached = a.totals[0] >= cake.content.line;
  const clockTime = cake.records[0]?.eventAt ?? 0n;
  const inside =
    a.crossingSlot >= a.fromSlot &&
    a.crossingSlot <= a.toSlot &&
    a.crossingTime > 0n &&
    a.crossingTime >= cake.createdAt &&
    a.crossingTime <= clockTime;
  return a.crossed ? sum && reached && inside : a.crossingSlot === 0n && a.crossingTime === 0n && !(sum && reached);
}

/** What `ledger_post` reads, from the chain. `rules` is `LedgerRules` at its PDA (`null`: never created). */
export type LedgerPostCheckInput = {
  poster: string;
  rules: RawAccount | null;
  cake: Cake;
  now: bigint;
  args: LedgerPostArgs;
};

/** `ledger_post`'s checks, in its order; nothing when the program would accept the post, else its refusal. */
export function checkLedgerPost({ poster, rules, cake, now, args }: LedgerPostCheckInput): void {
  if (rules === null) throw new AccountRefused("WrongOwner", "ledgerRules");
  const stored = decodeLedgerRules(rules);
  if (ledgerPoster(stored) !== poster) refuse("NotLedgerPoster");
  if ((cake.flags & QUESTION_CONSTANTS.CAKE_FLAG_LEDGER) === 0) refuse("LedgerRuleNotAllowed");
  if (cake.state !== CakeState.Open) refuse("CakeNotOpen");
  if (ledgerPostOf(cake).posted) refuse("LedgerAlreadyPosted");
  const slot = ledgerSlotOf(cake);
  if (!bytesEqual(args.ruleHash, cake.content.ruleHash) || !ledgerAllows(stored, slot, args.ruleHash))
    refuse("LedgerRuleNotAllowed");
  if (!ledgerInTime(cake, now)) refuse("LedgerPostOutOfTime");
  if (!ledgerRangeMatches(cake, args)) refuse("LedgerRangeMismatch");
  if (allZero(args.dataHash)) refuse("BadInstructionData");
  if (!ledgerTotalsFit(cake, args)) refuse("LedgerTotalInvalid");
  if (!ledgerCrossingAgrees(cake, args)) refuse("LedgerCrossingInvalid");
}

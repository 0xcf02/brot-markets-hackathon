/**
 * Purpose: the plan of one pot (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1, 7.2, 7.4 and 7.8; Sprint 50, lane qs), from its
 *          stored account, its Cake and its entries alone: each step only when the program's own condition for it holds
 *          as the pot's marks say, and every destination a stored field (the entry's baker, the pot's creator, a
 *          sponsor's place, the payer and the question marker), never one the keeper chooses. Pure; pot-duty.ts builds and
 *          sends what it returns. The Cake's records and its resolution are the Cake duties' (cake-duty.ts), which see
 *          the pot's Cake as any other. After the Cake is resolved: the tally of every join (`pot_tally`, a page of
 *          `JOINS_PER_TALLY` joins of one entry), which waits for no window; then `pot_finalize` once the question is
 *          final (an act of the review or the contest wrote `final_at`, the review window ended, or a contest lapsed)
 *          and every join is tallied; or, `POT_FINALIZE_LIMIT_SECS` (30 days) after the question became final, `pot_finalize`
 *          as a `Refund` with no tally (the backstop, I27), the joins then tallied for their rents. Once finalized
 *          (`Settling`), or a pot a cancel settled at once (`Settled`): each tallied entry's payment, Brot's fee, the creator's
 *          share, the opening prize, each added prize (a sponsor's place by its mark, the creator's own as the fourth)
 *          and, when every mark is done and no entry is left, the close. A step the program would refuse is refused in
 *          its simulation and costs nothing; the plan reads the marks so that it rarely asks.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 */
import type { Address } from "@solana/kit";
import {
  CakeState,
  Origin,
  potPublicState,
  PotSettleMode,
  QUESTION_CONSTANTS,
  Status,
  VoidReason,
  type ChainTime,
} from "@brot/sdk/read";

import { guessActive, guessDone, guessSteps, needsRecountEntries } from "./guess-plan";
import type { PotAt, PotEntryAt } from "./pot-chain";

export type PotStep =
  | { kind: "tally"; pot: Address; baker: Address; answer: number; from: number; to: number; recount?: boolean }
  | { kind: "finalize"; pot: Address; ride?: boolean }
  | { kind: "guessRecount"; pot: Address; radius?: bigint }
  | { kind: "settleEntry"; pot: Address; baker: Address; answer: number }
  | { kind: "collectFee"; pot: Address }
  | { kind: "creatorShare"; pot: Address; creator: Address }
  | { kind: "settlePrize"; pot: Address; recipient: Address }
  | { kind: "sponsorPrize"; pot: Address; sponsor: Address }
  | { kind: "close"; pot: Address; rentPayer: Address; question: Address };

/** Join accounts one `pot_tally` closes: 20 addresses keep the instruction well inside a transaction. */
export const JOINS_PER_TALLY = 20;
const ZERO = "11111111111111111111111111111111";

const inSettlement = (p: PotAt["pot"]) => p.status === Status.Settling || p.status === Status.Settled;
const inReview = (p: PotAt["pot"]) => p.status === Status.InReview || p.status === Status.Contested;

/** The moment the question became final: an act's `final_at`, the window's end, or the contest's lapse; null while open. */
export function finalMoment(at: PotAt, chain: ChainTime): bigint | null {
  if (!inReview(at.pot)) return null;
  // The SDK's view holds it: an act's `final_at`, else the window's end or the contest's lapse once chain time reached it.
  return potPublicState(at.pot, chain).finalSince;
}

/** The Cake is resolved (or void): what `pot_tally` and, before the backstop, `pot_finalize` ask (`CakeNotReady`). */
const resolved = (at: PotAt) => at.cake !== null && at.cake.state !== CakeState.Open;

/**
 * Whether the pot's joins wait to be tallied now: in review or contested with its Cake resolved and a result that reads
 * weights (a void reads none, `needs_tally`), or finalized as a `Refund`, whose joins close for their rent alone and
 * whose entries settle only once tallied (`NotTallied`).
 */
export const tallyOpen = (at: PotAt, chain: ChainTime): boolean =>
  at.pot.joinsTallied < at.pot.joinCount &&
  // The program refuses a page with `PotNotFinal` for the whole review window: the keeper tallies once the question is final.
  ((inReview(at.pot) && resolved(at) && at.pot.voidReason === VoidReason.None && finalMoment(at, chain) !== null) ||
    (at.pot.status === Status.Settling && at.pot.settleMode === PotSettleMode.Refund));

/** The entries the plan needs listed: joins to tally, or entries left to settle. */
export const needsPotEntries = (at: PotAt, chain: ChainTime): boolean =>
  tallyOpen(at, chain) ||
  (needsRecountEntries(at) && finalMoment(at, chain) !== null) ||
  (inSettlement(at.pot) && at.pot.entriesSettled < at.pot.entryCount);

function tallies(pot: Address, entries: readonly PotEntryAt[]): PotStep[] {
  const steps: PotStep[] = [];
  for (const { entry } of entries)
    for (let from = entry.joinsTallied; from < entry.joinCount; from += JOINS_PER_TALLY)
      steps.push({
        ...{ kind: "tally", pot, baker: entry.baker, answer: entry.answer },
        ...{ from, to: Math.min(from + JOINS_PER_TALLY, entry.joinCount) },
      });
  return steps;
}

/** The added prizes not settled: a sponsor's place by its mark (bit `i`), the creator's own prize as the fourth bit. */
function prizes(at: PotAt): PotStep[] {
  const p = at.pot;
  const steps: PotStep[] = [];
  p.sponsors.forEach((s, i) => {
    if (s.sponsor !== ZERO && ((p.prizesSettled >> i) & 1) === 0)
      steps.push({ kind: "sponsorPrize", pot: at.address, sponsor: s.sponsor });
  });
  // The creator's own prize is open while either part is nonzero (`prizes_open`: the pot's part or Brot's), as the program holds it.
  if ((p.creatorPrizeLamports > 0n || p.creatorPrizeBrot > 0n) && ((p.prizesSettled >> p.sponsors.length) & 1) === 0)
    steps.push({ kind: "sponsorPrize", pot: at.address, sponsor: p.creator });
  return steps;
}

/** The steps `at` takes now; `entries` are its existing entries (null when not listed). */
export function planPot(at: PotAt, entries: readonly PotEntryAt[] | null, chain: ChainTime): PotStep[] {
  const [p, pot, now] = [at.pot, at.address, chain.unixTimestamp];
  if (p.status === Status.Open) return []; // the Cake duties' (records, resolution); a cancelled pot is already Settled
  if (inReview(p)) {
    // Sprint 52: a typed guess's pot runs radius passes (guess-plan.ts); its own plan once the question is final.
    const fm = guessActive(at) ? finalMoment(at, chain) : null;
    if (fm !== null) {
      // The backstop (the question's final moment + 30 days, the ordinary one) is guessSteps's.
      const steps = guessSteps(at, entries, now, entries ? tallies(pot, entries) : [], fm);
      return steps.length > 0 || !guessDone(at) ? steps : [{ kind: "finalize", pot }]; // a confirmed pot's joins are all read
    }
    if (tallyOpen(at, chain)) {
      const backstop = finalMoment(at, chain);
      const late = backstop !== null && now >= backstop + BigInt(QUESTION_CONSTANTS.POT_FINALIZE_LIMIT_SECS);
      return late ? [{ kind: "finalize", pot }] : entries ? tallies(pot, entries) : [];
    }
    // A winner needs every join tallied; a void reads no weight (`pot_finalize`: `NotTallied` only when it reads one).
    const tallied = p.joinsTallied === p.joinCount || p.voidReason !== VoidReason.None;
    return tallied && resolved(at) && finalMoment(at, chain) !== null ? [{ kind: "finalize", pot }] : [];
  }
  const steps: PotStep[] = [];
  if (tallyOpen(at, chain)) steps.push(...(entries ? tallies(pot, entries) : []));
  for (const { entry } of entries ?? [])
    if (entry.joinsTallied === entry.joinCount)
      steps.push({ kind: "settleEntry", pot, baker: entry.baker, answer: entry.answer });
  const entriesDone = p.entriesSettled >= p.entryCount;
  // The fee waits for every entry (`CampaignNotSettled`); a house pot's share is Brot's and leaves with it.
  if (p.feeCollected === 0 && entriesDone) steps.push({ kind: "collectFee", pot });
  // A share is due in a `Split` and a `NobodyRight` only, and never to a house pot's creator (Brot's, collected with the fee).
  const pays = p.settleMode === PotSettleMode.Split || p.settleMode === PotSettleMode.NobodyRight;
  const shareDue = p.snapshot.share !== 0n && p.creatorShareSettled === 0 && p.origin !== Origin.House && pays;
  if (shareDue) steps.push({ kind: "creatorShare", pot, creator: p.creator });
  if (p.prizeSettled === 0) steps.push({ kind: "settlePrize", pot, recipient: p.creator });
  const open = prizes(at);
  steps.push(...open);
  // A share of zero is due to no one and counts as settled (`pot_close`'s own test).
  const shareDone = p.creatorShareSettled !== 0 || p.snapshot.share === 0n;
  const marks = p.feeCollected !== 0 && p.prizeSettled !== 0 && shareDone;
  if (p.status === Status.Settled && entriesDone && marks && open.length === 0)
    steps.push({ kind: "close", pot, rentPayer: p.payer, question: p.question });
  return steps;
}

/** Whether a step key is a `pot_finalize` that rides the last count's transaction (guess-plan.ts `rideFinalize`). */
export const isRide = (key: string): boolean => key.startsWith("potFinalizeRide:");

/** A step's identity across cycles (its back-off key and its log name). */
export function potStepKey(step: PotStep): string {
  switch (step.kind) {
    case "tally":
      return `potTally:${step.pot}:${step.baker}:${step.answer}:${step.recount ? "recount" : step.from}`;
    case "settleEntry":
      return `potEntry:${step.pot}:${step.baker}:${step.answer}`;
    case "finalize":
      return step.ride === true ? `potFinalizeRide:${step.pot}` : `potFinalize:${step.pot}`;
    case "sponsorPrize":
      return `potPrize:${step.pot}:${step.sponsor}`;
    default:
      return `pot${step.kind[0]!.toUpperCase()}${step.kind.slice(1)}:${step.pot}`;
  }
}

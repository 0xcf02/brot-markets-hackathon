/**
 * Purpose: the settlement plan of one campaign (TP §3.5, the keeper's cycle, steps 2 to 5), from its stored account,
 *          its entries and its sponsors' sealed fees alone: each step is planned only when the program's own
 *          conditions for it hold, as read in programs/brot-markets/src/instructions/settlement/*.rs, and every
 *          destination is a stored field (the entry's baker, the fee's sponsor, the campaign's creator and rent payer,
 *          the config's fee recipient), never one the keeper chooses. Pure; settle.ts builds and sends what it returns.
 * Version: 0.2.3 (Sprint 37: the contested tally; 0.2.2, Sprint 23's scaffold review: the share due by the program's
 *          own rule; 0.2.1, Sprint 16, the review's F6: a YES price result is tallied once its cut-off is final)
 * Sprint:  07 carry-over (Sprint 06 DoD); 14 and 15 (lane L14K); 16 (lane L16P); 23; 37 (lane s37a)
 *
 * Every open `SealedFee` is settled (`settle_sealed_fee`) once the campaign is finalized, and the close is planned
 * only when the campaign counts none open (`SealedFeesOpen` otherwise): the plan reads the fees, it never retries a
 * refused close. A contest that lapsed with no decision (the SDK's view: stage 2's deadline, or 48 hours after an
 * unread stage 1's) is finalized with its stored result; the keeper never opens, escalates or decides a contest.
 *
 * The tally of a YES price campaign waits until its proof is over `PRICE_RULES.proofDelaySeconds` (60 s) old, as the
 * program does (`CutoffNotFinal`, Sprint 16's O-3): until then an earlier proof may still move the cut-off back, and
 * from then on none can, so the joins are tallied at once, inside the window. Every other outcome cannot move its
 * cut-off and is tallied as soon as it is in review, so a team confirmation or void inside the window (which needs the
 * tallies) is not held up. Finalize waits for the window's end in every case.
 *
 * Since Sprint 37 (lane s37a), a contested campaign is tallied too, by the same rule and the same cut-off: the program
 * tallies in `Contested` since Sprint 35's fix round (the auditor's F-01), so a contest opened before every late join
 * was tallied no longer leaves its campaign stuck; its exits (the re-read, a decision, the lapse) all snapshot, and the
 * lapse's finalize waits for the tallies as the window's does.
 */
import type { Address } from "@solana/kit";
import {
  Currency,
  ESCROW_RENT_FLOOR,
  houseOpening,
  Outcome,
  PRICE_RULES,
  ReaderKind,
  SettleMode,
  Status,
  publicState,
  type Campaign,
} from "@brot/sdk/read";

import type { EntryAt, OpenCampaign, SealedFeeAt } from "./campaigns";
import type { V5Step } from "./settle-plan-v5";

export type Step =
  | V5Step
  | { kind: "tally"; campaign: Address; baker: Address; from: number; to: number }
  | { kind: "finalize"; campaign: Address }
  | { kind: "settleEntry"; campaign: Address; baker: Address }
  | { kind: "creatorShare"; campaign: Address; creator: Address; claim: boolean; coCreator?: Address }
  | { kind: "collectFee"; campaign: Address }
  | { kind: "settlePrize"; campaign: Address; recipient: Address }
  | { kind: "sealedFee"; campaign: Address; sponsor: Address }
  | { kind: "close"; campaign: Address; rentPayer: Address; question: Address }
  | { kind: "sweep"; feeRecipient: Address };

/** A campaign with no co-creator stores the zero address. */
const NO_CO_CREATOR = "11111111111111111111111111111111";

/** Join accounts closed by one `tally_late_joins`: 20 addresses keep the instruction well inside a transaction. */
export const JOINS_PER_TALLY = 20;

/** A creator share is owed (`settle_creator_share` refuses `CreatorShareNotDue` otherwise). */
export const shareDue = (c: Campaign) => !houseOpening(c) && c.settleMode === SettleMode.Split && c.creatorShare > 0n;

export const finalized = (c: Campaign) => c.status === Status.Settling || c.status === Status.Settled;

/** Sprint 37: the share's parts still to settle (the co-creator's has its own flag) and the reserves to claim. */
const hasCo = (c: Campaign) => c.coCreator !== NO_CO_CREATOR;
export const shareOpen = (c: Campaign) => !c.creatorShareSettled || (hasCo(c) && !c.coCreatorShareSettled);
export const shareReserved = (c: Campaign) => c.creatorShareReserved > 0n || c.coCreatorShareReserved > 0n;

/** `close_campaign`'s own test (`require_closable`): Settled, no entry, sealed fee or added prize open, the flags
 *  (the co-creator's too), no reserve but a SOL creator's who pays the rent, and no co-creator's reserve. */
export const closable = (c: Campaign) =>
  c.status === Status.Settled &&
  c.entriesOpen === 0 &&
  c.sealedFeesOpen === 0 &&
  c.sponsorsOpen === 0 &&
  c.feeCollected &&
  c.prizeSettled &&
  !shareOpen(c) &&
  (c.creatorShareReserved === 0n || (c.creator === c.rentPayer && c.currency === Currency.Sol)) &&
  c.coCreatorShareReserved === 0n;

/** A YES price result: its cut-off moves back to an earlier proof until its own proof is too old to be beaten. */
export const cutoffMayMove = (c: Campaign) => c.kind === ReaderKind.PriceTouch && c.outcome === Outcome.Yes;

/** The cut-off is final: the proof is over the proof age bound old, `now > publish_time + 60` (`CutoffNotFinal`). */
export const cutoffFinal = (c: Campaign, now: bigint) => now > c.publishTime + PRICE_RULES.proofDelaySeconds;

/** Joins wait to be tallied, and may be now: in review or contested (`TallyNotReady` otherwise, Sprint 35's F-01),
 *  and for a YES price result once its cut-off is final. */
export const tallyOpen = (c: Campaign, now: bigint) =>
  (c.status === Status.InReview || c.status === Status.Contested) &&
  c.entriesUntallied > 0 &&
  (!cutoffMayMove(c) || cutoffFinal(c, now));

/** A contest that lapsed with no decision, by the SDK's view: the stored result stands and finalize may run. */
export const contestLapsed = (c: Campaign, now: bigint) =>
  c.status === Status.Contested && publicState(c, { slot: 0n, epoch: 0n, unixTimestamp: now }).contestLapsed;

/** Settlement is due: the window ended, a contest lapsed, or the campaign is finalized (the idle alert's "settling"). */
export const settlementDue = (c: Campaign, now: bigint) =>
  (c.status === Status.InReview && now >= c.reviewEndsAt) || contestLapsed(c, now) || finalized(c);

/** The campaign needs its sponsors' sealed fees listed to be planned. */
export const needsSealed = (c: Campaign) => finalized(c) && c.sealedFeesOpen > 0;

/** The campaign needs its entries listed to be planned: joins to tally, or open entries. */
export const needsEntries = (c: Campaign, now: bigint) =>
  tallyOpen(c, now) || (c.status === Status.Settling && c.entriesOpen > 0);

/** There is settlement work this campaign could take now. */
export const inSettlement = (c: Campaign, now: bigint) => tallyOpen(c, now) || settlementDue(c, now);

function tallies(campaign: Address, entries: readonly EntryAt[]): Step[] {
  const steps: Step[] = [];
  for (const { entry } of entries) {
    for (let from = entry.joinsTallied; from < entry.joinCount; from += JOINS_PER_TALLY) {
      const to = Math.min(from + JOINS_PER_TALLY, entry.joinCount);
      steps.push({ kind: "tally", campaign, baker: entry.baker, from, to });
    }
  }
  return steps;
}

/**
 * The steps `at` takes now. `entries` and `sealed` are the campaign's existing entries and sealed fees (null when not
 * listed); `claimDue` lets a reserved creator share be retried (once a day, by the caller's clock).
 */
export function planCampaign(
  at: OpenCampaign,
  entries: readonly EntryAt[] | null,
  now: bigint,
  claimDue: boolean,
  sealed: readonly SealedFeeAt[] | null = null,
): Step[] {
  const c = at.campaign;
  const campaign = at.address;
  if (c.status === Status.InReview || c.status === Status.Contested) {
    if (tallyOpen(c, now)) return entries ? tallies(campaign, entries) : [];
    // Every exit snapshots (`NotTallied`): finalize waits for the tallies, then the window's end or the lapse.
    if (c.entriesUntallied > 0) return [];
    const ended = c.status === Status.InReview ? now >= c.reviewEndsAt : contestLapsed(c, now);
    return ended ? [{ kind: "finalize", campaign }] : [];
  }
  if (!finalized(c)) return []; // Open is the resolve task's; a live contest's re-read is contest.ts's
  const steps: Step[] = [];
  if (c.status === Status.Settling) {
    for (const { entry } of entries ?? []) {
      if (entry.joinsTallied === entry.joinCount) steps.push({ kind: "settleEntry", campaign, baker: entry.baker });
    }
  }
  // Sprint 37: a stored co-creator (V1) is passed too, and its part planned while unsettled or reserved.
  const co = hasCo(c) ? { coCreator: c.coCreator } : {};
  if (shareOpen(c) && shareDue(c)) {
    steps.push({ kind: "creatorShare", campaign, creator: c.creator, claim: false, ...co });
  } else if (!shareOpen(c) && shareReserved(c) && claimDue) {
    steps.push({ kind: "creatorShare", campaign, creator: c.creator, claim: true, ...co });
  }
  if (!c.prizeSettled) steps.push({ kind: "settlePrize", campaign, recipient: c.creator });
  if (!c.feeCollected && c.entriesOpen === 0) steps.push({ kind: "collectFee", campaign });
  for (const { fee } of sealed ?? []) steps.push({ kind: "sealedFee", campaign, sponsor: fee.sponsor });
  // Sprint 24: the close takes the campaign's question marker, as stored (zero for a campaign that has none).
  if (closable(c)) steps.push({ kind: "close", campaign, rentPayer: c.rentPayer, question: c.question });
  return steps;
}

/** `sweep_fees` once the fee vault holds at least `minimum` above its rent, to the config's fee recipient only. */
export function planSweep(feeVaultLamports: bigint | null, rentMin: bigint, minimum: bigint, feeRecipient: Address) {
  if (feeVaultLamports === null) return null;
  const surplus = feeVaultLamports - rentMin - ESCROW_RENT_FLOOR; // the floor stays for escrows (Sprint 29b)
  if (surplus <= 0n || surplus < minimum) return null; // nothing above the rent is `NothingToSweep`
  return { kind: "sweep", feeRecipient } satisfies Step;
}

/** A step's identity across cycles (its backoff key and its log name). */
export function stepKey(step: Step): string {
  switch (step.kind) {
    case "tally":
      return `tally:${step.campaign}:${step.baker}:${step.from}`;
    case "settleEntry":
      return `settleEntry:${step.campaign}:${step.baker}`;
    case "sealedFee":
    case "sponsorPrize":
      return `${step.kind}:${step.campaign}:${step.sponsor}`;
    case "voucherReclaim":
      return `voucherReclaim:${step.voucher}`;
    case "sweep":
      return "sweep";
    default:
      return `${step.kind}:${step.campaign}`;
  }
}

export { pendingOf, type Pending } from "./settle-pending";

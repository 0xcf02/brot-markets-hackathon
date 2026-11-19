/**
 * Purpose: what the summary says for a contest's opening or escalation, its re-read and the admin's stage-2 decision
 *          (Sprint 14), from the bytes signed and, when the screen read it, the campaign: which of the team's two acts
 *          the call's byte names (S1, D2), when a matching re-read may pay, the decision, its reason, and where the
 *          10% opening fee goes. A house-failure void refunds the fee, entries or none (Sprint 35's fix round, F-02):
 *          the summary states the branch the program will take when it knows the campaign, and the rule when it
 *          does not (review fix F6). A re-read names a proof only when one is offered (F9).
 * Version: 0.4.0 (Sprint 45: the fee's way from `campaign_void_class`, P-1's byte included, and `ExponentChanged` a
 *          house failure; 0.3.4, Sprint 44: `ExponentChanged` refused as a signed reason; 0.3.3, Sprint 43: the
 *          pool-price kind's two silences refused as signed reasons, `PoolTooQuiet` a house failure; 0.3.2, Sprint 35's
 *          fix round: a house-failure void refunds the fee with no entry too; 0.3.1, Sprint 23's scaffold review:
 *          `CreatorCancelled` refused as a signed reason; 0.3.0, the act from the signed byte, the second review's S1)
 * Sprint:  14 (lane L14B, review fixes F6 and F9; D2; the second review's S1); 23; 35; 43; 45
 */
import type { Instruction } from "@solana/kit";

import { TEAM_OPEN_CONTEST_DISCRIMINATOR } from "../idl/generated/instructions";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import type { Campaign } from "../read/accounts";
import { bytesToHex } from "../read/bytes";
import { CLUSTERS, type Cluster } from "../read/clusters";
import {
  ContestDecision,
  ContestStage,
  PROGRAM_ID,
  ReaderKind,
  Status,
  SYSTEM_PROGRAM_ID,
  VoidReason,
} from "../read/constants";
import { formatUtc } from "../read/format";
import { campaignVoidClass, isPythFailure } from "../read/math/campaign-void";
import { TEAM_VOID_REASONS } from "./decide-contest";

type Slots = Record<string, { address: string }>;

/**
 * The reasons only the program records, never a signer: the creator's cancel, Sprint 43's two pool silences, and
 * Sprint 44's `ExponentChanged` (9: the devnet build refuses it from a signer, the mainnet build has no reason 9).
 */
const UNSIGNABLE: readonly VoidReason[] = [
  VoidReason.CreatorCancelled,
  VoidReason.PoolTooQuiet,
  VoidReason.PoolSwapsDisabled,
  VoidReason.ExponentChanged,
];

/**
 * Why a team void or an admin decision is refused for its signed reason: `CreatorCancelled` (byte 6) is the creator's
 * cancel's alone, and `PoolTooQuiet` and `PoolSwapsDisabled` (7 and 8) the pool-price reader's; the program refuses
 * them from a team key or the admin (`BadInstructionData`, `void_reason::signed_reason`; Sprint 23's scaffold review,
 * Sprint 43). `null` for any other instruction or reason.
 */
export function signedReasonProblem(type: B, data: { reason?: unknown; voidReason?: unknown }): string | null {
  const reason = type === B.TeamVoidCampaign ? data.reason : type === B.AdminDecideContest ? data.voidReason : null;
  if (!UNSIGNABLE.includes(reason as VoidReason)) return null;
  return `the program refuses ${VoidReason[reason as VoidReason]} as a team's or the admin's void reason (BadInstructionData)`;
}

/**
 * A void reason's class decides the 10% opening fee: the program's `is_house_failure` (`void_reason.rs`), Sprint 44's
 * `ExponentChanged` (9) included, which no signer passes (tests/sdk/contract-p1.test.ts holds the list to its source).
 */
export const HOUSE_FAILURES: readonly VoidReason[] = [
  VoidReason.MissedWindow,
  VoidReason.TeamHouseFailure,
  VoidReason.PoolTooQuiet,
  VoidReason.ExponentChanged,
];

/** Sprint 45 (P-1): the rule, when the campaign was not read and its build reads P-1's byte, for a Pyth failure. */
const P1_RULE =
  " (unless it is a price campaign opened while the Pyth-failure switch was on: a Pyth failure is then Brot's, and the fee goes back too)";

/**
 * What a void with `reason` returns, as the program's `opener_return` decides it: an outside cause keeps the fee; a
 * house failure refunds it, whether an entry landed or not (Sprint 35's fix round, F-02; spec I5′). Sprint 45 (P-1): the
 * class is `campaign_void_class`'s, read with the campaign when the screen read it, on the build of `cluster`; unread,
 * a reason P-1 can turn (`StaleFeed`) names both branches where the build reads the byte (devnet, or no cluster named).
 */
function voidReturns(reason: VoidReason, stored: Campaign | undefined, cluster: Cluster | undefined): string {
  const all = "every entry and the prize go back";
  const house =
    stored === undefined
      ? HOUSE_FAILURES.includes(reason)
      : campaignVoidClass({ ...stored, voidReason: reason }, cluster) === "HouseFailure";
  const turns = cluster === undefined || CLUSTERS[cluster].readsPriceFailureByte;
  const rule = stored === undefined && turns && isPythFailure(ReaderKind.PriceTouch, reason) ? P1_RULE : "";
  if (!house) return `${all}, and the 10% opening fee stays with Brot${rule}`;
  if (stored !== undefined && stored.firstBaker === SYSTEM_PROGRAM_ID)
    return "the prize and the 10% opening fee go back to whoever opened (no entry is in the pot)";
  return `${all}, and the 10% opening fee goes back to whoever opened`;
}

/** The admin's decision at stage 2 of a contest, in words, from the bytes signed, the campaign as read and its cluster. */
export function decisionText(
  campaign: string | undefined,
  d: Record<string, any>,
  stored?: Campaign,
  cluster?: Cluster,
): string {
  const note = `note hash ${bytesToHex(d.noteHash)}`;
  if (d.decision === ContestDecision.Confirm) {
    const refused =
      d.voidReason === VoidReason.None
        ? ""
        : ` with void reason ${VoidReason[d.voidReason]}, which the program refuses (ConfirmWithVoidReason)`;
    return `As the admin, confirm the stored result of contested campaign ${campaign}${refused}: it pays out as stored; ${note}`;
  }
  const reason = VoidReason[d.voidReason];
  if (!TEAM_VOID_REASONS.includes(d.voidReason)) {
    return `As the admin, void contested campaign ${campaign} (${reason}), which the program refuses (VoidReasonNotForTeam); ${note}`;
  }
  return `As the admin, void contested campaign ${campaign} (${reason}): ${voidReturns(d.voidReason, stored, cluster)}; ${note}`;
}

/** Stage 1's deadline as a date, when the screen read the campaign at stage 1; nothing otherwise. */
function stage1Deadline(stored: Campaign | undefined): string {
  const atStage1 = stored?.status === Status.Contested && stored.contestStage === ContestStage.Stage1;
  return atStage1 ? ` (${formatUtc(stored.contestEndsAt)})` : "";
}

const TO_THE_ADMIN =
  "the re-read closes and the admin has 48 hours to confirm or void the stored result, never to invert it (with no decision by then, it pays out as stored)";

/**
 * The campaigns `earlier` opens a contest on (`team_open_contest` with byte 1), so the instructions after them in the
 * same transaction meet a contested campaign (the "reader in doubt" pair: open, then send to the admin).
 */
export function contestsOpened(earlier: readonly Instruction[]): Set<string> {
  const opens = (ix: Instruction) =>
    ix.programAddress === PROGRAM_ID && ix.data?.length === 2 && ix.data[0] === TEAM_OPEN_CONTEST_DISCRIMINATOR;
  const opened = earlier.filter((ix) => opens(ix) && ix.data![1] === ContestStage.Stage1);
  return new Set(opened.flatMap((ix) => (ix.accounts?.[2] ? [ix.accounts[2].address] : [])));
}

/** Why the program refuses `stage` on the campaign as the screen read it, or "" when it fits or was not read. */
function contestRefusal(stage: number, stored: Campaign | undefined, openedEarlier: boolean): string {
  if (openedEarlier) {
    const why = "an opening earlier in this transaction contests it (ContestAlreadyOpen)";
    return stage === ContestStage.Stage1 ? `, which the program refuses: ${why}` : "";
  }
  if (stored === undefined) return "";
  const contested = stored.status === Status.Contested;
  if (stage === ContestStage.Stage1) {
    return contested ? ", which the program refuses: the campaign is contested already (ContestAlreadyOpen)" : "";
  }
  if (!contested) return ", which the program refuses: the campaign is not contested (NotContested)";
  if (stored.contestStage !== ContestStage.Stage1) {
    return ", which the program refuses: it is at stage 2 already (WrongContestStage)";
  }
  return "";
}

/**
 * `team_open_contest(stage)`, in words, the act named from the signed byte (the second review's S1), never from the
 * screen's read of the campaign: byte 1 opens a contest (stage 1, 24 hours), byte 2 sends one to the admin (stage 2,
 * 48 hours), any other byte is refused. The read only adds the refusal the program will give, and stage 1's deadline;
 * an opening earlier in the same transaction (`openedEarlier`) stands for the read.
 */
export function contestOpenText(
  campaign: string | undefined,
  stage: number,
  stored?: Campaign,
  openedEarlier = false,
): string {
  const refused = contestRefusal(stage, stored, openedEarlier);
  const deadline = openedEarlier ? ", 24 hours after the opening earlier in this transaction" : stage1Deadline(stored);
  if (stage === ContestStage.Stage1) {
    return `Contest the result of campaign ${campaign} (stage 1, 24 hours)${refused}: its payout pauses until the reading is run again (the same reading pays out as stored, but only after stage 1's 24 hours, during which a team key may send the contest to the admin; a different one gives the admin 48 hours to confirm or void, never to invert)`;
  }
  if (stage === ContestStage.Stage2) {
    return `Send the contest of campaign ${campaign} to the admin (stage 2, 48 hours)${refused}: only a contest at stage 1, before stage 1's deadline${deadline}, from which the program refuses it (ContestDeadlinePassed); ${TO_THE_ADMIN}`;
  }
  return `Contest campaign ${campaign} with stage byte ${stage}, which the program refuses (BadInstructionData): the byte is 1 (open) or 2 (send to the admin)`;
}

/**
 * A contest's re-read, in words: a matching reading pays only from stage 1's deadline on (D2), dated when the screen
 * read the campaign; a proof is named only when one is offered (the program's own address offers none).
 */
export function rereadText(campaign: string | undefined, a: Slots, stored?: Campaign): string {
  const proof =
    a.proofAccount.address === PROGRAM_ID
      ? ""
      : `, with ${a.proofAccount.address} offered as proof (a proof the reader refuses refuses the re-read)`;
  return `Run the reading of contested campaign ${campaign} again from ${a.metricAccount.address}${proof}: the same result pays out as stored, but only from stage 1's deadline on${stage1Deadline(stored)}, 24 hours after the contest opened (before it the program refuses the re-read, RereadBeforeTimelock); a different one opens stage 2, where the admin may confirm or void for 48 hours (counted from stage 1's deadline once that has passed)`;
}

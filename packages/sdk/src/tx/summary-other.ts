/**
 * Purpose: what the summary says for the instructions that move no money out of a signer's wallet (the
 *          admin, team and settlement instructions), each with the values it signs: the new admin, the fee
 *          recipient, the team keys, every creation parameter, the admin's decision on a contest. Also the exact
 *          data size of every instruction, so a summary never describes bytes the program would refuse as
 *          `BadInstructionData`.
 * Version: 0.2.3 (Sprint 25's review round: a cancel named for both readings when the campaign was not read; 0.2.2,
 *          Sprint 25: the Levain credits' grant and close, the two free openings' sizes, a house campaign's cancel;
 *          0.2.1, Sprint 24: the creator's cancel, and the close's question marker)
 * Sprint:  05 (SDK); the scaffold of Sprints 14–15 (2026-10-13); 14 (lane L14B); 15 (lane L15); 23; 24; 25
 */
import * as G from "../idl/generated/instructions";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { ACCOUNT_LEN, Origin } from "../read/constants";
import { formatSol, formatUtc } from "../read/format";
import type { Campaign } from "../read/accounts";
import {
  kindParamsText,
  limitsText,
  paramsText,
  rolesText,
  scheduleText,
  switchesText,
  tiersText,
} from "./summary-config";
import { contestOpenText, decisionText, rereadText } from "./summary-contest";
export { signedReasonProblem } from "./summary-contest";

export { paramsText } from "./summary-config";

/** The part of the summary's context these instructions read (`SummaryContext`, ./summary-brot.ts). */
type OtherContext = {
  campaigns?: ReadonlyMap<string, Campaign>;
  contestsOpenedEarlier?: ReadonlySet<string>;
  linkRent?: bigint;
};

/**
 * Each instruction's data size, discriminator included, from the generated decoders. The scaffold's stubs of Sprints
 * 14–15 have none until their lanes write their summary, so the summary never trusts them.
 */
export const DATA_SIZE: Partial<Record<B, number>> = {
  [B.AdminInitializeConfig]: G.getAdminInitializeConfigInstructionDataDecoder().fixedSize,
  [B.AdminSetTeam]: G.getAdminSetTeamInstructionDataDecoder().fixedSize,
  [B.AdminSetCreationParams]: G.getAdminSetCreationParamsInstructionDataDecoder().fixedSize,
  [B.AdminSetFeeRecipient]: G.getAdminSetFeeRecipientInstructionDataDecoder().fixedSize,
  [B.AdminTransferAdmin]: G.getAdminTransferAdminInstructionDataDecoder().fixedSize,
  [B.AdminAcceptAdmin]: G.getAdminAcceptAdminInstructionDataDecoder().fixedSize,
  [B.TeamPauseEntries]: G.getTeamPauseEntriesInstructionDataDecoder().fixedSize,
  [B.AdminResumeEntries]: G.getAdminResumeEntriesInstructionDataDecoder().fixedSize,
  [B.UserOpenCampaign]: G.getUserOpenCampaignInstructionDataDecoder().fixedSize,
  [B.UserJoinCampaign]: G.getUserJoinCampaignInstructionDataDecoder().fixedSize,
  [B.ResolveCampaign]: G.getResolveCampaignInstructionDataDecoder().fixedSize,
  [B.TeamConfirmResult]: G.getTeamConfirmResultInstructionDataDecoder().fixedSize,
  [B.TeamVoidCampaign]: G.getTeamVoidCampaignInstructionDataDecoder().fixedSize,
  [B.TeamOpenContest]: G.getTeamOpenContestInstructionDataDecoder().fixedSize,
  [B.FinalizeCampaign]: G.getFinalizeCampaignInstructionDataDecoder().fixedSize,
  [B.SettleEntry]: G.getSettleEntryInstructionDataDecoder().fixedSize,
  [B.SettleCreatorShare]: G.getSettleCreatorShareInstructionDataDecoder().fixedSize,
  [B.CollectFee]: G.getCollectFeeInstructionDataDecoder().fixedSize,
  [B.SettlePrize]: G.getSettlePrizeInstructionDataDecoder().fixedSize,
  [B.CloseCampaign]: G.getCloseCampaignInstructionDataDecoder().fixedSize,
  [B.SweepFees]: G.getSweepFeesInstructionDataDecoder().fixedSize,
  [B.TallyLateJoins]: G.getTallyLateJoinsInstructionDataDecoder().fixedSize,
  [B.UserLinkReferrer]: G.getUserLinkReferrerInstructionDataDecoder().fixedSize,
  // Sprint 14, lane L14B: the contest's re-read and the admin's decision.
  [B.RereadCampaign]: G.getRereadCampaignInstructionDataDecoder().fixedSize,
  [B.AdminDecideContest]: G.getAdminDecideContestInstructionDataDecoder().fixedSize,
  // Lane L15 (Sprint 15): the sealed entry (said by ./summary-sealed.ts) and its fee's settlement.
  [B.SponsorJoinCampaign]: G.getSponsorJoinCampaignInstructionDataDecoder().fixedSize,
  [B.SettleSealedFee]: G.getSettleSealedFeeInstructionDataDecoder().fixedSize,
  // Sprint 23: the six v2 section setters.
  [B.AdminSetTiers]: G.getAdminSetTiersInstructionDataDecoder().fixedSize,
  [B.AdminSetSchedule]: G.getAdminSetScheduleInstructionDataDecoder().fixedSize,
  [B.AdminSetLimits]: G.getAdminSetLimitsInstructionDataDecoder().fixedSize,
  [B.AdminSetRoles]: G.getAdminSetRolesInstructionDataDecoder().fixedSize,
  [B.AdminSetSwitches]: G.getAdminSetSwitchesInstructionDataDecoder().fixedSize,
  [B.AdminSetKindParams]: G.getAdminSetKindParamsInstructionDataDecoder().fixedSize,
  // Sprint 24: the creator's cancel.
  [B.CreatorCancelCampaign]: G.getCreatorCancelCampaignInstructionDataDecoder().fixedSize,
  // Sprint 25: the Levain credits and the two free openings.
  [B.CreditsSet]: G.getCreditsSetInstructionDataDecoder().fixedSize,
  [B.CreditsClose]: G.getCreditsCloseInstructionDataDecoder().fixedSize,
  [B.UserOpenWithCredit]: G.getUserOpenWithCreditInstructionDataDecoder().fixedSize,
  [B.HouseOpenCampaign]: G.getHouseOpenCampaignInstructionDataDecoder().fixedSize,
};

/**
 * The rent a referral link's account (96 bytes) takes from the referee, never returned (review fix F7): the cluster's
 * own figure when the screen read it (`SummaryContext.linkRent`, ./summary-brot.ts), else the runtime's default rent,
 * 6,960 lamports a byte with the 128-byte account header (1,559,040), above what devnet charged on 2026-10-08
 * (TP 3.4.4).
 */
export const DEFAULT_LINK_RENT = (BigInt(ACCOUNT_LEN.referralLink) + 128n) * 6_960n;

/** The most an instruction described here takes from a signer's wallet: only a link's rent, which never comes back. */
export function otherLamports(type: B, ctx: OtherContext = {}): bigint {
  return type === B.UserLinkReferrer ? (ctx.linkRent ?? DEFAULT_LINK_RENT) : 0n;
}

type Slots = Record<string, { address: string }>;

function teamText(teamLen: number, team: readonly string[]): string {
  if (teamLen > team.length) return `${teamLen} keys, more than its ${team.length} slots (the program refuses it)`;
  const keys = team.slice(0, teamLen);
  return keys.length === 0 ? "none (then nobody can pause entries)" : keys.join(", ");
}

/** One line for an instruction that takes nothing from the signer's wallet but the network fee. */
export function describeOther(type: B, a: Slots, d: Record<string, any>, ctx: OtherContext = {}): string {
  const campaign = a.campaign?.address;
  const stored = campaign === undefined ? undefined : ctx.campaigns?.get(campaign);
  switch (type) {
    case B.AdminInitializeConfig:
      return `Initialise the program's config and fee vault: admin ${d.admin}, fee recipient ${d.feeRecipient}; ${paramsText(d.params)}; tiers: ${tiersText(d.tiers)}; schedule: ${scheduleText(d.schedule)}; limits: ${limitsText(d.limits)}; switches: ${switchesText(d.switches)}; no role and no kind parameter (the upgrade authority pays both rents)`;
    case B.AdminSetTeam:
      return `Set the team keys to ${teamText(d.teamLen, d.team)}`;
    case B.AdminSetCreationParams:
      return `Change the creation parameters for future campaigns to: ${paramsText(d.creationParams)}`;
    case B.AdminSetTiers:
      return `Replace the opening tiers for future campaigns with: ${tiersText(d.tierTable)}`;
    case B.AdminSetSchedule:
      return `Replace the schedule for future campaigns with: ${scheduleText(d.scheduleParams)}`;
    case B.AdminSetLimits:
      return `Replace the limits with: ${limitsText(d.limitParams)}`;
    case B.AdminSetRoles:
      return `Replace the roles with: ${rolesText(d.roleKeys)}`;
    case B.AdminSetSwitches:
      return `Replace the switches with: ${switchesText(d.switches)}`;
    case B.AdminSetKindParams:
      return `Replace the kind parameters with: ${kindParamsText(d.kindParams)}`;
    case B.AdminSetFeeRecipient:
      return `Change where the fee vault is swept to ${d.feeRecipient}`;
    case B.AdminTransferAdmin:
      return `Name ${d.newAdmin} the pending admin (the role passes when that key accepts it)`;
    case B.AdminAcceptAdmin:
      return `Accept the admin role as ${a.newAdmin.address}`;
    case B.TeamPauseEntries:
      return "Pause entries and openings (payouts continue)";
    case B.AdminResumeEntries:
      return "Resume entries and openings";
    case B.ResolveCampaign:
      return `Record the outcome of campaign ${campaign} from ${a.metricAccount.address}`;
    case B.TeamConfirmResult:
      return `Confirm the result of campaign ${campaign} and end its review window`;
    case B.TeamOpenContest:
      return contestOpenText(campaign, d.stage, stored, ctx.contestsOpenedEarlier?.has(campaign ?? "") ?? false);
    case B.RereadCampaign:
      return rereadText(campaign, a, stored);
    case B.AdminDecideContest:
      return decisionText(campaign, d, stored);
    case B.FinalizeCampaign:
      return `Finalize campaign ${campaign} after its review window`;
    case B.SettleEntry:
      return `Pay ${a.baker.address}'s entry in campaign ${campaign}`;
    case B.SettleCreatorShare:
      return `Pay the creator's share of campaign ${campaign} to ${a.creator.address}`;
    case B.CollectFee:
      return `Collect Brot's fee of campaign ${campaign}`;
    case B.SettlePrize:
      return `Return the prize of campaign ${campaign} to ${a.recipient.address}`;
    case B.CloseCampaign: {
      // A campaign that stores no marker gets its own address in the slot (`buildCloseCampaign`), never read.
      const marker =
        a.question.address === campaign ? "no question marker" : `its question marker ${a.question.address}`;
      return `Close campaign ${campaign} and ${marker}; the rent goes back to ${a.rentPayer.address}`;
    }
    case B.CreatorCancelCampaign: {
      // Sprint 25: a house campaign is cancelled by the house opener or a team key, not as its creator; it holds no
      // prize and no opening fee. Without the campaign read, both readings are named.
      const house = stored?.origin === Origin.House;
      const as =
        stored === undefined
          ? "as its creator (for a house campaign, as the house opener or a team key)"
          : house
            ? "for the house"
            : "as its creator";
      const refund = house
        ? "a house campaign holds no prize and no opening fee"
        : "the prize back to the creator; Brot keeps the opening fee";
      const burned = stored?.creditUsed ? "; its Levain credit stays spent" : "";
      return `Cancel campaign ${campaign} ${as} ${a.canceller.address}, before its first entry: it settles as a refund (${refund})${burned}, and the question can be opened again once it closes`;
    }
    case B.CreditsSet:
      return `Set ${d.creator}'s Levain credits to ${d.loaf} Loaf, ${d.batch} Batch and ${d.bakery} Bakery (level ${d.level}), valid until ${formatUtc(d.expiresAt)}, replacing what it holds; refused unless its record is at revision ${d.expectedRevision}; ${a.authority.address} pays the rent of a record created now, returned to it when the record closes`;
    case B.CreditsClose:
      return `Close the Levain credits record ${a.credits.address} (every balance zero, or expired), its rent back to ${a.rentPayer.address}, who paid it`;
    case B.SweepFees:
      return `Sweep the fee vault to ${a.feeRecipient.address}`;
    case B.TallyLateJoins:
      return `Tally ${a.baker.address}'s joins in campaign ${campaign}`;
    case B.UserLinkReferrer: {
      const rent = ctx.linkRent === undefined ? `at most ${formatSol(DEFAULT_LINK_RENT)}` : formatSol(ctx.linkRent);
      return `Record ${d.referrer} as the wallet that referred ${a.referee.address}, once and for good (no instruction changes or removes the link); ${a.referee.address} pays the rent of the link's account, ${rent} SOL, which is never returned`;
    }
    case B.SettleSealedFee:
      return `Settle ${a.sponsor.address}'s held fee on campaign ${campaign}: back to that sponsor on a void the house caused, else to Brot's fee vault; the SealedFee closes, its rent back to the sponsor`;
    default:
      return `Brot Markets instruction ${B[type]}`;
  }
}

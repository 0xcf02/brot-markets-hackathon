/**
 * Purpose: what the summary says for the instructions that move no money out of a signer's wallet (the
 *          admin, team and settlement instructions), each with the values it signs: the new admin, the fee
 *          recipient, the team keys, every creation parameter, the admin's decision on a contest. The exact data size
 *          of every instruction is ./summary-sizes.ts's, re-exported here.
 * Version: 0.2.7 (Sprint 43: the pool window's track, with its rent, and close; 0.2.6, Sprint 26: an added prize's
 *          settlement; a close names the Brot parts of added prizes it moves, and
 *          a cancel what it does to them; 0.2.4,
 *          Sprint 27: an entry's settlement names the voucher principal it sends Brot's fee vault, the sizes moved out;
 *          0.2.3, Sprint 25: the credits' grant and close, a house cancel; 0.2.1, Sprint 24)
 * Sprint:  05 (SDK); the scaffold of Sprints 14–15 (2026-10-13); 14 (lane L14B); 15 (lane L15); 23 to 27; 43
 */
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { ACCOUNT_LEN, Origin } from "../read/constants";
import { formatSol, formatUtc } from "../read/format";
import type { Campaign } from "../read/accounts";
import type { Cluster } from "../read/clusters";
import {
  fornadaLimitsText,
  kindParamsText,
  limitsText,
  paramsText,
  rolesText,
  scheduleText,
  switchesText,
  tiersText,
} from "./summary-config";
import { contestOpenText, decisionText, rereadText } from "./summary-contest";
import { cancelledPrizesText, describeSettleSponsorPrize } from "./summary-prizes";
export { signedReasonProblem } from "./summary-contest";

export { paramsText } from "./summary-config";

/** The part of the summary's context these instructions read (`SummaryContext`, ./summary-brot.ts). */
type OtherContext = {
  /** Sprint 44: the cluster the bytes go to, for the kind masks' words; Sprint 45: a void's class (read/clusters.ts). */
  cluster?: Cluster;
  campaigns?: ReadonlyMap<string, Campaign>;
  contestsOpenedEarlier?: ReadonlySet<string>;
  linkRent?: bigint;
};

/** Each instruction's data size, discriminator included (Sprint 27: in ./summary-sizes.ts, re-exported here). */
export { DATA_SIZE } from "./summary-sizes";

/**
 * The rent a referral link's account (96 bytes) takes from the referee, never returned (review fix F7): the cluster's
 * own figure when the screen read it (`SummaryContext.linkRent`, ./summary-brot.ts), else the runtime's default rent,
 * 6,960 lamports a byte with the 128-byte account header (1,559,040), above what devnet charged on 2026-10-08
 * (TP 3.4.4).
 */
export const DEFAULT_LINK_RENT = (BigInt(ACCOUNT_LEN.referralLink) + 128n) * 6_960n;

/**
 * Sprint 43: the rent of a pool window's account (464 bytes), which the first `track_pool_window` takes from its payer
 * and `close_pool_window` returns, at the runtime's default rate (as `DEFAULT_LINK_RENT`): 4,120,320 lamports.
 */
export const DEFAULT_POOL_WINDOW_RENT = (BigInt(ACCOUNT_LEN.poolWindow) + 128n) * 6_960n;

/**
 * The most an instruction described here takes from a signer's wallet: a link's rent, which never comes back, and a
 * pool window's, which comes back when the window closes.
 */
export function otherLamports(type: B, ctx: OtherContext = {}): bigint {
  if (type === B.TrackPoolWindow) return DEFAULT_POOL_WINDOW_RENT;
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
      return `Initialise the program's config and fee vault: admin ${d.admin}, fee recipient ${d.feeRecipient}; ${paramsText(d.params)}; tiers: ${tiersText(d.tiers)}; schedule: ${scheduleText(d.schedule)}; limits: ${limitsText(d.limits, ctx.cluster)}; switches: ${switchesText(d.switches, ctx.cluster)}; no role and no kind parameter (the upgrade authority pays both rents)`;
    case B.AdminSetTeam:
      return `Set the team keys to ${teamText(d.teamLen, d.team)}`;
    case B.AdminSetCreationParams:
      return `Change the creation parameters for future campaigns to: ${paramsText(d.creationParams)}`;
    case B.AdminSetTiers:
      return `Replace the opening tiers for future campaigns with: ${tiersText(d.tierTable)}`;
    case B.AdminSetSchedule:
      return `Replace the schedule for future campaigns with: ${scheduleText(d.scheduleParams)}`;
    case B.AdminSetLimits:
      return `Replace the limits with: ${limitsText(d.limits, ctx.cluster)}; the Fornada's: ${fornadaLimitsText(d.fornada)}`;
    case B.AdminSetRoles:
      return `Replace the roles with: ${rolesText(d.roleKeys)}`;
    case B.AdminSetSwitches:
      return `Replace the switches with: ${switchesText(d.switches, ctx.cluster)}`;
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
    case B.AdminSetUsdc:
      return `Set the USDC mint for new USDC campaigns and vouchers to ${a.usdcMint.address} (those already open keep their own), and create the fee vault's token account for it, ${a.feeVaultToken.address}, unless it exists`;
    case B.EscrowRelease:
      return `Pay escrow ${a.escrow.address} (of ${a.source.address}, in mint ${a.mint.address}) to ${a.recipient.address}'s token account ${a.recipientToken.address}: every unit it holds, then close it with its rent back to Brot's fee vault ${a.feeVault.address}`;
    case B.ResolveCampaign:
      return `Record the outcome of campaign ${campaign} from ${a.metricAccount.address}`;
    case B.TeamConfirmResult:
      return `Confirm the result of campaign ${campaign} and end its review window`;
    case B.TeamOpenContest:
      return contestOpenText(campaign, d.stage, stored, ctx.contestsOpenedEarlier?.has(campaign ?? "") ?? false);
    case B.RereadCampaign:
      return rereadText(campaign, a, stored);
    case B.AdminDecideContest:
      return decisionText(campaign, d, stored, ctx.cluster);
    case B.FinalizeCampaign:
      return `Finalize campaign ${campaign} after its review window`;
    case B.SettleEntry:
      return `Pay ${a.baker.address}'s entry in campaign ${campaign}; the voucher principal of a refunded part goes to Brot's fee vault ${a.feeVault.address}, never to the baker`;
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
      return `Close campaign ${campaign} and ${marker}; the rent goes back to ${a.rentPayer.address}, and the dust and the Brot parts of added prizes that no void returned go to Brot's fee vault ${a.feeVault.address}`;
    }
    case B.CreatorCancelCampaign: {
      // Sprint 25: a house campaign is cancelled by the house opener or a team key, not as its creator; it holds no
      // prize and no opening fee. Without the campaign read, both readings are named. Sprint 26: what the cancel does
      // to the added prizes (./summary-prizes.ts).
      const house = stored?.origin === Origin.House;
      const as =
        stored === undefined
          ? "as its creator (for a house campaign, as the house opener or a team key)"
          : house
            ? "for the house"
            : "as its creator";
      const refund = house
        ? "a house campaign holds no prize of its own and no opening fee"
        : "the prize back to the creator; Brot keeps the opening fee";
      const burned = stored?.creditUsed ? "; its Levain credit stays spent" : "";
      return `Cancel campaign ${campaign} ${as} ${a.canceller.address}, before its first entry: it settles as a refund (${refund})${cancelledPrizesText(stored)}${burned}, and the question can be opened again once it closes`;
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
    case B.SettleSponsorPrize:
      return describeSettleSponsorPrize(a);
    case B.TrackPoolWindow:
      return `Copy what the record ${a.record.address} of pool ${a.pool.address} holds into campaign ${campaign}'s window ${a.window.address}; the first call creates the window, ${a.payer.address} paying its rent, at most ${formatSol(DEFAULT_POOL_WINDOW_RENT)} SOL, returned when it closes`;
    case B.ClosePoolWindow:
      return `Close campaign ${campaign}'s pool window ${a.window.address}, its rent back to ${a.payer.address}, who paid it`;
    default:
      return `Brot Markets instruction ${B[type]}`;
  }
}

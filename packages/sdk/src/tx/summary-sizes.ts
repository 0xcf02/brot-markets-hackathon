/**
 * Purpose: the exact data size of every instruction the summary describes, discriminator included, from the generated
 *          decoders, so a summary never describes bytes the program would refuse as `BadInstructionData`. An
 *          instruction with no size here is never trusted (the stubs, until their sprint writes their summary).
 * Version: 0.1.6 (Sprint 49: the pot's eleven; 0.1.5, Sprint 47: the Cake's four; 0.1.4, Sprint 44: `admin_set_formats`; 0.1.3, Sprint 43: the pool window's two; 0.1.2, Sprint 30: the Fornada; 0.1.1, Sprint 26: the added prizes; 0.1.0, Sprint 27: moved out of ./summary-other.ts, which re-exports it;
 *          the seeder and the vouchers)
 * Sprint:  05 (SDK); the scaffold of Sprints 14–15 (2026-10-13); 14 (lane L14B); 15 (lane L15); 23; 24; 25; 26; 27; 43
 */
import * as G from "../idl/generated/instructions";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";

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
  // Sprint 26: the added prizes (the add said by ./summary-prizes.ts).
  [B.SponsorAddPrize]: G.getSponsorAddPrizeInstructionDataDecoder().fixedSize,
  [B.SettleSponsorPrize]: G.getSettleSponsorPrizeInstructionDataDecoder().fixedSize,
  // Sprint 27: the seeder's entry and the vouchers (said by ./summary-vouchers.ts).
  [B.SeederJoinCampaign]: G.getSeederJoinCampaignInstructionDataDecoder().fixedSize,
  [B.VoucherLoad]: G.getVoucherLoadInstructionDataDecoder().fixedSize,
  [B.UserJoinWithVoucher]: G.getUserJoinWithVoucherInstructionDataDecoder().fixedSize,
  [B.VoucherReclaim]: G.getVoucherReclaimInstructionDataDecoder().fixedSize,
  // Sprint 29: the USDC mint (V1).
  [B.AdminSetUsdc]: G.getAdminSetUsdcInstructionDataDecoder().fixedSize,
  // Sprint 29b: an escrow paid out (V1).
  [B.EscrowRelease]: G.getEscrowReleaseInstructionDataDecoder().fixedSize,
  // Sprint 30: the Fornada (V1, said by ./summary-fornada.ts).
  [B.FornadaCreate]: G.getFornadaCreateInstructionDataDecoder().fixedSize,
  [B.FornadaBuyTicket]: G.getFornadaBuyTicketInstructionDataDecoder().fixedSize,
  [B.FornadaSettle]: G.getFornadaSettleInstructionDataDecoder().fixedSize,
  [B.FornadaSettleTicket]: G.getFornadaSettleTicketInstructionDataDecoder().fixedSize,
  [B.FornadaClose]: G.getFornadaCloseInstructionDataDecoder().fixedSize,
  // Sprint 43: the pool-price kind's window, tracked and closed.
  [B.TrackPoolWindow]: G.getTrackPoolWindowInstructionDataDecoder().fixedSize,
  [B.ClosePoolWindow]: G.getClosePoolWindowInstructionDataDecoder().fixedSize,
  // Sprint 44: the formats section's setter (said by ./summary-formats.ts; the devnet build's only).
  [B.AdminSetFormats]: G.getAdminSetFormatsInstructionDataDecoder().fixedSize,
  // Sprint 47: the Cake's four (said by ./summary-cake.ts; the devnet build's only).
  [B.CakeCreate]: G.getCakeCreateInstructionDataDecoder().fixedSize,
  [B.CakeRecord]: G.getCakeRecordInstructionDataDecoder().fixedSize,
  [B.CakeResolve]: G.getCakeResolveInstructionDataDecoder().fixedSize,
  [B.CakeRelease]: G.getCakeReleaseInstructionDataDecoder().fixedSize,
  // Sprint 49: the pot's openings, joins, prize, cancel, review and contest (said by ./summary-pot-words.ts).
  [B.PotOpen]: G.getPotOpenInstructionDataDecoder().fixedSize,
  [B.HousePotOpen]: G.getHousePotOpenInstructionDataDecoder().fixedSize,
  [B.PotJoin]: G.getPotJoinInstructionDataDecoder().fixedSize,
  [B.PotVoucherJoin]: G.getPotVoucherJoinInstructionDataDecoder().fixedSize,
  [B.PotAddPrize]: G.getPotAddPrizeInstructionDataDecoder().fixedSize,
  [B.TeamPotConfirm]: G.getTeamPotConfirmInstructionDataDecoder().fixedSize,
  [B.TeamPotVoid]: G.getTeamPotVoidInstructionDataDecoder().fixedSize,
  [B.TeamPotOpenContest]: G.getTeamPotOpenContestInstructionDataDecoder().fixedSize,
  [B.PotReread]: G.getPotRereadInstructionDataDecoder().fixedSize,
  [B.AdminPotDecide]: G.getAdminPotDecideInstructionDataDecoder().fixedSize,
  [B.PotCreatorCancel]: G.getPotCreatorCancelInstructionDataDecoder().fixedSize,
  // Sprint 50: the pot's tally, snapshot, settlements and close (said by ./summary-pot-settle.ts).
  [B.PotTally]: G.getPotTallyInstructionDataDecoder().fixedSize,
  [B.PotGuessRecount]: G.getPotGuessRecountInstructionDataDecoder().fixedSize,
  [B.PotFinalize]: G.getPotFinalizeInstructionDataDecoder().fixedSize,
  [B.PotSettleEntry]: G.getPotSettleEntryInstructionDataDecoder().fixedSize,
  [B.PotCollectFee]: G.getPotCollectFeeInstructionDataDecoder().fixedSize,
  [B.PotSettleCreatorShare]: G.getPotSettleCreatorShareInstructionDataDecoder().fixedSize,
  [B.PotSettlePrize]: G.getPotSettlePrizeInstructionDataDecoder().fixedSize,
  [B.PotSettleSponsorPrize]: G.getPotSettleSponsorPrizeInstructionDataDecoder().fixedSize,
  [B.PotClose]: G.getPotCloseInstructionDataDecoder().fixedSize,
  // Sprint 55: R3's two (said by ./summary-ledger.ts; the devnet build's only).
  [B.AdminSetLedger]: G.getAdminSetLedgerInstructionDataDecoder().fixedSize,
  [B.LedgerPost]: G.getLedgerPostInstructionDataDecoder().fixedSize,
};

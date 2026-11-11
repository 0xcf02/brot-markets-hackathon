/**
 * Purpose: `checkSponsorPrize`, the SDK's mirror of `sponsor_add_prize`'s rules for the preview (Sprint 26): from the
 *          campaign, the config, what is at the sponsor's `PrizeSponsor` address, the SOL/USD account and the chain's
 *          clock, the first refusal the program would return, or the charge it would take. Mirrors
 *          programs/brot-markets/src/instructions/prizes/sponsor_add_prize.rs and checks/sponsors.rs (V5-PROGRAM-SPEC
 *          1.0.5 section 5.5). A USDC campaign's charge in units, no price read (2026-11-11).
 * Version: 0.1.0 (USDC; 0.0.1, Sprint 26)
 * Sprint:  26 (sponsorship by added prizes); USDC on devnet
 *
 * Order, as the handler runs it after its slot checks: the SPONSOR switch (`FeatureDisabled`); no judge, neither the
 * admin nor a team key (`JudgeAddsNoPrize`); `Open`; before the entry close; the pause (`JoinWhilePaused`); the
 * creation rules' version the client signs (`CreationParamsChanged`); one prize per wallet (`SponsorAlreadyAdded`); a
 * third party's range and place, or the creator's ceiling; the charge (./../prize-quote.ts: the SOL/USD account, the
 * creator's minimum, `max_lamports`).
 */
import type { Address } from "@solana/kit";

import { isTeamKey, type Campaign, type GlobalConfig, type RawAccount } from "../accounts";
import { CREATOR_PRIZE_MAX_USD, FEATURES, OperatingLevel, PROGRAM_ID, Status } from "../constants";
import { BrotRefusal, isRefusal, refuse } from "../errors";
import { chargeSponsorPrize, type PrizeCharge } from "../prize-quote";
import type { FetchedAccount } from "../quote";
import type { ChainTime } from "../rpc";

export type SponsorPrizeCheckInput = {
  campaign: Campaign;
  config: GlobalConfig;
  /** The signing sponsor. */
  sponsor: Address;
  /** What is at the sponsor's `PrizeSponsor` address, as fetched; `null` when nothing is there. */
  prizeSponsor: RawAccount | null;
  solUsd: FetchedAccount;
  chain: ChainTime;
  usd: bigint;
  maxLamports: bigint;
  /** The creation rules' version the client will sign; omitted, the config's own. */
  expectedParamsVersion?: number;
};

export type SponsorPrizeCheck =
  { ok: true; charge: PrizeCharge; isCreator: boolean } | { ok: false; refusal: BrotRefusal };

function check(input: SponsorPrizeCheckInput): Extract<SponsorPrizeCheck, { ok: true }> {
  const { campaign, config, chain } = input;
  if ((config.switches.featuresEnabled & FEATURES.sponsor) === 0) refuse("FeatureDisabled");
  if (input.sponsor === config.admin || isTeamKey(config, input.sponsor)) refuse("JudgeAddsNoPrize");
  if (campaign.status !== Status.Open) refuse("CampaignNotOpen");
  if (chain.unixTimestamp >= campaign.entriesCloseAt) refuse("EntriesClosed");
  if (config.operatingLevel !== OperatingLevel.Normal) refuse("JoinWhilePaused");
  const version = config.paramsVersion;
  if ((input.expectedParamsVersion ?? version) !== version) refuse("CreationParamsChanged");
  if (input.prizeSponsor?.owner === PROGRAM_ID) refuse("SponsorAlreadyAdded");
  const isCreator = input.sponsor === campaign.creator;
  if (isCreator) {
    if (input.usd > CREATOR_PRIZE_MAX_USD) refuse("SponsorAmountOutOfRange");
  } else {
    const { sponsorMinUsd, sponsorMaxUsd, maxSponsors } = config.limits;
    if (input.usd < sponsorMinUsd || input.usd > sponsorMaxUsd) refuse("SponsorAmountOutOfRange");
    if (campaign.sponsorsCount >= maxSponsors) refuse("TooManySponsors");
  }
  const charge = chargeSponsorPrize({
    rules: { maxPriceAge: config.params.maxPriceAge, maxPriceConfBps: config.params.maxPriceConfBps },
    usd: input.usd,
    sponsorPrizeBps: campaign.sponsorPrizeBps,
    maxLamports: input.maxLamports,
    solUsd: input.solUsd,
    clock: chain,
    creatorMinLamports: isCreator ? campaign.minEntryLamports : null,
    currency: campaign.currency,
  });
  return { ok: true, charge, isCreator };
}

/** The preview's verdict on an added prize: its charge, or the program's refusal in its order. */
export function checkSponsorPrize(input: SponsorPrizeCheckInput): SponsorPrizeCheck {
  try {
    return check(input);
  } catch (error) {
    if (isRefusal(error)) return { ok: false, refusal: error };
    throw error;
  }
}

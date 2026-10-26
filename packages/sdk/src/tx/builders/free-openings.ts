/**
 * Purpose: the two free openings (V5-PROGRAM-SPEC sections 5.2 and 5.3), built by the Codama client with every
 *          program address derived here: a partner KOL's opening with one Levain credit (`user_open_with_credit`)
 *          and the house's opening, by the house opener or a team key (`house_open_campaign`). Nothing is charged;
 *          the opener pays the rents of the campaign, its vault and its question marker, back at close.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 *
 * The house opening's builder is the one the off-chain lane's keeper injects (Sprint 31, `KEEPER_MODE=house`): it
 * persists the id before sending, simulates, then sends. A builder checks nothing a program rule decides (A-10).
 */
import { type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { getHouseOpenCampaignInstruction, getUserOpenWithCreditInstruction } from "../../idl/generated/instructions";
import { SOL_USD_ACCOUNT, Tier } from "../../read/constants";
import { creditsAddress } from "../../read/pdas";
import { openingAccounts, withCurveConfig, type QuestionArgs } from "./opening-accounts";

/** The zero address: the co-creator a credit opening names before V1 (section 5.14, switched off). */
const NO_CO_CREATOR = "11111111111111111111111111111111" as Address;

/** A free opening's arguments: the question and the terms the opener saw, nothing to pay. */
export type FreeOpeningArgs = QuestionArgs & {
  /** `GlobalConfig.params_version` as read for the preview. */
  expectedParamsVersion: number;
};

/**
 * `user_open_with_credit`: the KOL `creator` opens free, consuming one credit of `tier` (Loaf, Batch or Bakery) from
 * its own record, `["credits", creator]`; the campaign is `Credit`, counted as open, with the tier's creator share
 * and a prize of 0 unless the KOL adds its own. A team key is refused (`TeamKeyOpensHouse`), the admin
 * (`AdminOpensNoCampaign`), and a wallet with no record (`NoCredit`). The co-creator stays zero until V1. Accounts as `buildOpenCampaign`'s, the credits record
 * third.
 */
export async function buildOpenWithCredit(a: {
  creator: TransactionSigner;
  args: FreeOpeningArgs & { tier: Tier.Loaf | Tier.Batch | Tier.Bakery };
  metricAccount?: Address;
  curveConfig?: Address;
  questionGridSecs?: number;
}): Promise<Instruction> {
  const at = await openingAccounts(a);
  const ix = getUserOpenWithCreditInstruction({
    creator: a.creator,
    config: at.config,
    credits: await creditsAddress(a.creator.address),
    campaign: at.campaign,
    vault: at.vault,
    question: at.question,
    metricAccount: at.metricAccount,
    solUsdPrice: SOL_USD_ACCOUNT,
    id: a.args.id,
    tier: a.args.tier,
    kind: a.args.kind,
    direction: at.direction,
    feedId: at.feedId,
    target: a.args.target,
    deadlineAt: a.args.deadlineAt,
    epoch: at.epoch,
    expectedParamsVersion: a.args.expectedParamsVersion,
    coCreator: NO_CO_CREATOR,
    coCreatorShareBps: 0,
  });
  return withCurveConfig(ix, a.curveConfig);
}

/**
 * `house_open_campaign`: the house opener (`GlobalConfig.house_opener`) or a team key opens a free house campaign in
 * the house kinds; it is `House`, tier `None`, never counted as open, and its share (`house_share_bps`, copied at opening)
 * goes to Brot's fee vault through `collect_fee`. The config is read only. A team key that opens one cannot confirm,
 * void or contest it afterwards (`TeamActOnOwnCampaign`): another team key judges it.
 */
export async function buildHouseOpenCampaign(a: {
  opener: TransactionSigner;
  args: FreeOpeningArgs;
  metricAccount?: Address;
  curveConfig?: Address;
  questionGridSecs?: number;
}): Promise<Instruction> {
  const at = await openingAccounts(a);
  const ix = getHouseOpenCampaignInstruction({
    opener: a.opener,
    config: at.config,
    campaign: at.campaign,
    vault: at.vault,
    question: at.question,
    metricAccount: at.metricAccount,
    solUsdPrice: SOL_USD_ACCOUNT,
    id: a.args.id,
    kind: a.args.kind,
    direction: at.direction,
    feedId: at.feedId,
    target: a.args.target,
    deadlineAt: a.args.deadlineAt,
    epoch: at.epoch,
    expectedParamsVersion: a.args.expectedParamsVersion,
  });
  return withCurveConfig(ix, a.curveConfig);
}

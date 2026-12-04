/**
 * Purpose: the two free openings (V5-PROGRAM-SPEC sections 5.2 and 5.3), built by the Codama client with every
 *          program address derived here: a partner KOL's opening with one Levain credit (`user_open_with_credit`)
 *          and the house's opening, by the house opener or a team key (`house_open_campaign`). Nothing is charged;
 *          the opener pays the rents of the campaign, its vault and its question marker, back at close.
 * Version: 0.2.2 (Sprint 54: the operator trailer of a house demonstration; 0.2.1, Sprint 43: the pool-price kind's four accounts; 0.2.0, Sprint 29: the currency, the credit
 *          opening's co-creator, the token tail)
 * Sprint:  25 (house campaigns and Levain credits); 29; 43; 54
 *
 * The house opening's builder is the one the off-chain lane's keeper injects (Sprint 31, `KEEPER_MODE=house`): it
 * persists the id before sending, simulates, then sends. A builder checks nothing a program rule decides (A-10).
 */
import { type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { getHouseOpenCampaignInstruction, getUserOpenWithCreditInstruction } from "../../idl/generated/instructions";
import { SOL_USD_ACCOUNT, Tier } from "../../read/constants";
import { creditsAddress } from "../../read/pdas";
import {
  coCreatorArgs,
  openingAccounts,
  openingExtras,
  type CoCreator,
  type PoolAccounts,
  type QuestionArgs,
} from "./opening-accounts";
import { withOperators } from "./house-operators";
import type { Usdc } from "./token-tail";

/** The zero address: the co-creator a credit opening names before V1 (section 5.14, switched off). */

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
 * third. Like every raw builder of an opening it adds no `SetComputeUnitLimit`: the opening reads the feed list one entry at a time, so a caller
 * puts `openingComputeLimit()` (./opening-budget.ts) in front, as `prepareOpenCampaign` does.
 */
export async function buildOpenWithCredit(a: {
  creator: TransactionSigner;
  args: FreeOpeningArgs & { tier: Tier.Loaf | Tier.Batch | Tier.Bakery };
  metricAccount?: Address;
  curveConfig?: Address;
  /** Sprint 43: `PoolPriceAverage`'s pool record, mint and two vaults. */
  poolAccounts?: PoolAccounts;
  questionGridSecs?: number;
  /** Sprint 29 (V1): a co-creator who signs too, and a USDC opening's mint. */
  coCreator?: CoCreator;
  usdc?: Usdc;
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
    ...coCreatorArgs(a.coCreator),
    currency: at.currency,
  });
  const kind = { curveConfig: a.curveConfig, poolAccounts: a.poolAccounts };
  return openingExtras(ix, { campaign: at.campaign, ...kind, coCreator: a.coCreator, usdc: a.usdc });
}

/**
 * `house_open_campaign`: the house opener (`GlobalConfig.house_opener`) or a team key opens a free house campaign in
 * the house kinds; it is `House`, tier `None`, never counted as open, and its share (`house_share_bps`, copied at opening)
 * goes to Brot's fee vault through `collect_fee`. The config is read only. A team key that opens one cannot confirm,
 * void or contest it afterwards (`TeamActOnOwnCampaign`): another team key judges it. It adds no `SetComputeUnitLimit` (see `buildOpenWithCredit`).
 */
export async function buildHouseOpenCampaign(a: {
  opener: TransactionSigner;
  args: FreeOpeningArgs;
  metricAccount?: Address;
  curveConfig?: Address;
  /** Sprint 43: `PoolPriceAverage`'s pool record, mint and two vaults. */
  poolAccounts?: PoolAccounts;
  questionGridSecs?: number;
  /** Sprint 29 (V1): a USDC house campaign's mint. */
  usdc?: Usdc;
  /**
   * Sprint 54, kinds 9 to 18 only: the demonstration's operator keys (at most two), copied into the campaign and refused at
   * every join. Appended as the 64-byte trailer the program reads after the arguments (./house-operators.ts).
   */
  operators?: readonly Address[];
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
    currency: at.currency,
  });
  const opened = await openingExtras(ix, {
    campaign: at.campaign,
    curveConfig: a.curveConfig,
    poolAccounts: a.poolAccounts,
    usdc: a.usdc,
  });
  return withOperators(opened, a.args.kind, a.operators);
}

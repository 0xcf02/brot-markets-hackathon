/**
 * Purpose: the instructions of a campaign's open life, built by the Codama client with every program
 *          address derived here: opening (`user_open_campaign`), joining (`user_join_campaign`) and
 *          resolving (`resolve_campaign`); and the random campaign id the retry guard needs (T17). The two free
 *          openings are in ./free-openings.ts, and the accounts all three share in ./opening-accounts.ts.
 * Version: 0.4.1 (Sprint 43: the pool-price kind's four accounts; 0.4.0, Sprint 29: the currency, the co-creator and
 *          the token tail; 0.3.2, Sprint 28: the join's Turbo bound;
 *          0.3.1, Sprint 27: the join's SOL/USD account; 0.3.0, Sprint 25: a paid tier only; 0.2.0, Sprint 24: the tier)
 * Sprint:  05 (SDK); 24; 25; 27; 28; 29; 43
 *
 * A builder checks nothing a program rule decides: ../../read/validate/open-campaign.ts mirrors the
 * opening's rules for the preview, and the program decides (A-10).
 */
import { type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getCreatorCancelCampaignInstruction,
  getResolveCampaignInstruction,
  getUserJoinCampaignInstruction,
  getUserOpenCampaignInstruction,
} from "../../idl/generated/instructions";
import { SOL_USD_ACCOUNT, Side, Tier } from "../../read/constants";
import { configAddress, entryAddress, joinAddress, vaultAddress } from "../../read/pdas";
import {
  coCreatorArgs,
  openingAccounts,
  openingExtras,
  type CoCreator,
  type PoolAccounts,
  type QuestionArgs,
} from "./opening-accounts";
import { withLedgerJoin } from "./ledger";
import { campaignTail, ataAddress, withAccounts, type Usdc } from "./token-tail";

export { DEFAULT_QUESTION_GRID_SECS } from "./opening-accounts";

/** The arguments of a paid opening (`OpenCampaignArgs`); the price-only and epoch-only fields default to zero. */
export type OpenCampaignArgs = QuestionArgs & {
  /**
   * The tier paid at its exact price (`Loaf`, `Batch`, `Bakery`). `None` is refused by the program since Sprint 25
   * (`TierUnknown`): a team key opens free through `buildHouseOpenCampaign`, a KOL through `buildOpenWithCredit`.
   */
  tier: Tier;
  /** The most lamports the creator accepts to pay (T25); only what moves into the vault, rents apart. */
  maxLamports: bigint;
  /** `GlobalConfig.params_version` as read for the preview. */
  expectedParamsVersion: number;
};

/** Sprint 29 (V1, switched off): a co-creator who signs too, and a USDC opening's mint. */
type V1Opening = { coCreator?: CoCreator; usdc?: Usdc };

/**
 * `user_open_campaign`, by any wallet but a team key (`TeamKeyOpensHouse` since Sprint 25). The metric account defaults
 * to the feed's sponsored account for the price kind, the only one the program accepts there; the other kinds must
 * name theirs. The question marker is the PDA of the key the program computes (V5-PROGRAM-SPEC section 5.9) at the
 * config's `question_deadline_grid_secs` (`questionGridSecs`, 300 by default; a marker at any other address is
 * `PdaMismatch`). `DbcGraduated` also passes its pool's `PoolConfig`, read-only, after the ten listed accounts, and
 * `PoolPriceAverage` the pool's record, its token's mint and its two vaults (Sprint 43); no other kind does. It adds no `SetComputeUnitLimit`: a
 * price opening's cost grows with its feed's place in the list, so a caller puts `openingComputeLimit()` (../opening-budget.ts) in front, as
 * `prepareOpenCampaign` does.
 */
export async function buildOpenCampaign(
  a: {
    creator: TransactionSigner;
    args: OpenCampaignArgs;
    metricAccount?: Address;
    curveConfig?: Address;
    poolAccounts?: PoolAccounts;
    questionGridSecs?: number;
  } & V1Opening,
): Promise<Instruction> {
  const at = await openingAccounts(a);
  const ix = getUserOpenCampaignInstruction({
    creator: a.creator,
    config: at.config,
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
    maxLamports: a.args.maxLamports,
    epoch: at.epoch,
    expectedParamsVersion: a.args.expectedParamsVersion,
    currency: at.currency,
    ...coCreatorArgs(a.coCreator),
  });
  const payer = a.creator.address;
  const extras = {
    curveConfig: a.curveConfig,
    poolAccounts: a.poolAccounts,
    coCreator: a.coCreator,
    usdc: a.usdc,
    payer,
  };
  return openingExtras(ix, { campaign: at.campaign, ...extras });
}

/**
 * `user_join_campaign`. `joinIndex` is the baker's `join_count` before this join (0 for the first). Since Sprint 27 the
 * join reads the sponsored SOL/USD account for its USD value (V5-PROGRAM-SPEC 1.0.4 section 5.8): never refused on the
 * price's value, only on a wrong account, which a builder never passes. Since Sprint 28 a join may add the Turbo,
 * `floor(amount × turbo_surcharge_bps ÷ 10,000)` paid on top from the baker's wallet, bounded by `maxTurboLamports`
 * (V5-PROGRAM-SPEC 1.0.5 section 5.7); `turboSurcharge` gives the exact surcharge at the campaign's copied rate.
 */
export async function buildJoinCampaign(a: {
  baker: TransactionSigner;
  campaign: Address;
  /** The campaign's stored `metric_account`. */
  metricAccount: Address;
  side: Side;
  amount: bigint;
  /** The least return, in bps of the amount, the baker accepts (the program refuses below it). */
  minReturnBps: number;
  /** The baker's entry total before this join: the retry guard (A-9). */
  expectedEntryTotal: bigint;
  joinIndex: number;
  /** The most Turbo surcharge the baker accepts on top of `amount` (Sprint 28); 0 or left out: no Turbo. */
  maxTurboLamports?: bigint;
  /** Sprint 29: a USDC campaign's mint; the tail pays from the baker's ATA. */
  usdc?: Usdc;
  /** Sprint 55's fix round: an R3 campaign (a kind 19 Cake with the ledger flag): `LedgerRules` leads the tail, before a USDC tail. */
  r3?: boolean;
}): Promise<Instruction> {
  const ix = await withLedgerJoin(
    getUserJoinCampaignInstruction({
      baker: a.baker,
      config: await configAddress(),
      campaign: a.campaign,
      vault: await vaultAddress(a.campaign),
      entry: await entryAddress(a.campaign, a.baker.address),
      metricAccount: a.metricAccount,
      join: await joinAddress(a.campaign, a.baker.address, a.joinIndex),
      solUsdPrice: SOL_USD_ACCOUNT,
      side: a.side,
      amount: a.amount,
      minReturnBps: a.minReturnBps,
      expectedEntryTotal: a.expectedEntryTotal,
      maxTurboLamports: a.maxTurboLamports ?? 0n,
    }),
    a.r3,
  );
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, [await ataAddress(a.baker.address, a.usdc.mint)]));
}

/**
 * `creator_cancel_campaign` (V5-PROGRAM-SPEC section 5.10): the stored creator cancels its campaign before the first
 * entry; it becomes a settled Refund, and `settle_prize`, `collect_fee` and `close_campaign` follow as for any void.
 */
export async function buildCreatorCancelCampaign(a: {
  canceller: TransactionSigner;
  campaign: Address;
}): Promise<Instruction> {
  return getCreatorCancelCampaignInstruction({
    canceller: a.canceller,
    config: await configAddress(),
    campaign: a.campaign,
  });
}

/** `resolve_campaign`: any wallet, top level only. The price kind's YES proof defaults to the metric account. */
export function buildResolveCampaign(a: { campaign: Address; metricAccount: Address; proofAccount?: Address }) {
  return getResolveCampaignInstruction({
    campaign: a.campaign,
    metricAccount: a.metricAccount,
    proofAccount: a.proofAccount ?? a.metricAccount,
  });
}

/**
 * A random u64 campaign id (T17): draw it once, save it, and reuse it on every retry, so a repeated
 * opening fails on the existing account instead of paying twice. Needs `crypto.getRandomValues`,
 * which React Native must polyfill.
 */
export function randomCampaignId(): bigint {
  const webCrypto = (globalThis as { crypto?: { getRandomValues?: (bytes: Uint8Array) => Uint8Array } }).crypto;
  if (!webCrypto?.getRandomValues) throw new Error("crypto.getRandomValues is missing: polyfill it on this runtime");
  const bytes = webCrypto.getRandomValues(new Uint8Array(8));
  return bytes.reduce((value, byte, i) => value | (BigInt(byte) << BigInt(8 * i)), 0n);
}

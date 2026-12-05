/**
 * Purpose: A-3 for an opening: re-read the config, the SOL/USD price account, the metric account, the
 *          campaign's address, its question marker and the chain's clock; quote the tier's payment and its
 *          `max_lamports`; check every rule of the opening with `validateOpenCampaign`, in the program's order; then
 *          build, summarise the very bytes the wallet signs, simulate, and show the whole debit (the payment, the
 *          rents, the network fee) before the wallet. `ok` only when all of it passed.
 * Version: 0.5.3 (Sprint 56: the opening's compute-unit limit; 0.5.2, Sprint 46's fix round: where kind 10's stakes come from; 0.5.1: kinds 9 and 10; the kind's accounts in
 *          ./prepare-open-reads.ts; 0.5.0, Sprint 37b: USDC and a co-creator, ./prepare-open-v1.ts, and the durable nonce;
 *          0.4.1, Sprint 25: `Tier.None` and a team key refused at the check; 0.4.0, Sprint 24: the tier, the marker)
 * Sprint:  05 (SDK); 24; 25; 37b; 46
 *
 * The id is drawn here when not given and returned: the client saves it before signing and reuses it on a retry (T17,
 * A-9). A quote the price refuses (a stale SOL/USD account) does not stop the checks: they return the program's first
 * refusal. A USDC opening (37b) reads no price: its bound is the tier's units, the creator's USDC account is read first
 * (`funds`), the debit's `usdc` holds the units. A co-creator signs later (`nonce`, so the bytes outlive a blockhash).
 * Kind 10's two stakes come from the caller (the program reads both by syscall in the epoch the transaction lands in):
 * one `getVoteAccounts` read at the Clock's epoch, the vote account's `activatedStake` and the sum over `current` and
 * `delinquent` [INF: what `sol_get_epoch_stake` gives; a few bps either side is the simulation's to settle].
 */
import { compileTransaction, type TransactionSigner } from "@solana/kit";

import {
  ACCOUNT_LEN,
  Currency,
  Direction,
  readsFeed,
  SOL_USD_ACCOUNT,
  SYSTEM_PROGRAM_ID,
  Tier,
} from "../read/constants";
import { decodeGlobalConfig, signedTerms } from "../read/accounts";
import { hexToBytes } from "../read/bytes";
import { questionKey } from "../read/math/question";
import { campaignAddress, configAddress, questionAddress, sponsoredPriceAddress, vaultAddress } from "../read/pdas";
import { assertDeploy } from "../read/program-data";
import { readChainTime, readEpochSchedule, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import { validateOpenCampaign, type OpenCampaignCheckInput } from "../read/validate/open-campaign";
import { buildOpenCampaign, randomCampaignId } from "./builders/campaign";
import { openingMessage, type NonceLifetime } from "./message";
import { kindAccountsOf, readAt as read } from "./prepare-open-reads";
import { coCreatorSlot, openingBound, openingDebitOf, usdcFunds } from "./prepare-open-v1";
import type { OpeningChoice, PreparedOpening } from "./prepare-open-types";
import { simulate } from "./simulate";
import { summarizeMessage } from "./summary";

export type { OpeningChoice, PreparedOpening } from "./prepare-open-types";

const shape = (x: { account: { owner: string; data: Uint8Array } | null }) =>
  x.account ? { owner: x.account.owner, dataLength: x.account.data.length } : null;

export async function prepareOpenCampaign(a: {
  rpc: SolanaRpc;
  creator: TransactionSigner;
  choice: OpeningChoice;
  id?: bigint;
  marginBps?: number;
  /** The target cluster's build: its feed list and the curve floor (drill or real). */
  build?: OpenCampaignCheckInput["build"];
  /** `StakeAtLeast` and `StakeShareAtLeast`: the vote account's current epoch stake (RPC `getVoteAccounts`). */
  voteStake?: bigint | null;
  /** `StakeShareAtLeast` (Sprint 46): the cluster's total current epoch stake, the sum over every vote account. */
  clusterStake?: bigint | null;
  /** A-8: the program deploy this client was built for (`null`: none known); checked first when given. */
  deploySlot?: bigint | null;
  /** Sprint 37b: the creator's co-signing nonce and its value, for a co-created opening (./nonce.ts). */
  nonce?: NonceLifetime;
}): Promise<PreparedOpening> {
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const id = a.id ?? randomCampaignId();
  const { choice, rpc } = a;
  const currency = choice.currency ?? Currency.Sol;
  const feedId =
    choice.feedId === undefined
      ? new Uint8Array(32)
      : typeof choice.feedId === "string"
        ? hexToBytes(choice.feedId)
        : choice.feedId;
  const metricAddress = choice.metricAccount ?? (await sponsoredPriceAddress(feedId));
  const campaign = await campaignAddress(id);
  const [config, solUsd, metric, campaignAccount, vaultAccount] = await Promise.all([
    read(rpc, await configAddress()),
    read(rpc, SOL_USD_ACCOUNT),
    read(rpc, metricAddress),
    read(rpc, campaign),
    read(rpc, await vaultAddress(campaign)),
  ]);
  if (!config.account) throw new Error("the program's config does not exist on this cluster");
  const decoded = decodeGlobalConfig(config.account);
  const grid = decoded.schedule.questionDeadlineGridSecs;
  const direction = choice.direction ?? Direction.Above;
  const epoch = choice.epoch ?? 0n;
  const key = questionKey({ ...choice, direction, epoch, metricAccount: metricAddress, currency }, grid);
  const questionAccount = await read(rpc, await questionAddress(key));
  // A graduation opening's pool config, a pool-price opening's four accounts (./prepare-open-reads.ts).
  const usdcMint = decoded.usdcMint === SYSTEM_PROGRAM_ID ? null : decoded.usdcMint;
  const { curve, poolAt, pool } = await kindAccountsOf(rpc, choice.kind, metric.account, usdcMint);
  const [clock, epochSchedule] = await Promise.all([readChainTime(rpc), readEpochSchedule(rpc)]);
  const bound = openingBound({
    config: decoded,
    tier: choice.tier,
    currency,
    solUsd: solUsd.account,
    clock,
    marginBps: a.marginBps,
  });
  const co = choice.coCreator;
  const args = {
    id,
    tier: choice.tier,
    kind: choice.kind,
    direction,
    feedId,
    target: choice.target,
    deadlineAt: choice.deadlineAt,
    maxLamports: bound.maxLamports,
    epoch,
    expectedParamsVersion: decoded.paramsVersion,
    currency,
    coCreator: co?.address,
    coCreatorShareBps: co?.shareBps,
  };
  const check = await validateOpenCampaign({
    signer: a.creator.address,
    args,
    config: decoded,
    clock,
    metricAddress,
    metric: metric.account,
    solUsd: solUsd.account,
    campaignAccount: shape(campaignAccount),
    vaultAccount: shape(vaultAccount),
    questionAccount: shape(questionAccount),
    build: a.build,
    epochSchedule,
    voteStake: a.voteStake ?? null,
    clusterStake: a.clusterStake ?? null,
    curveConfigAddress: curve?.at,
    curveConfig: curve?.account ?? null,
    poolAccounts: pool?.map((p) => p.account ?? { address: p.at, owner: SYSTEM_PROGRAM_ID, data: new Uint8Array() }),
  });
  if (!check.ok) return { ok: false, stage: "check", id, check };
  if (!bound.quoted) throw new Error("the quote refused an opening the checks accept: nothing was built");
  const usdc = currency === Currency.Usdc ? { mint: decoded.usdcMint } : undefined;
  if (usdc) {
    const funds = await usdcFunds(rpc, a.creator.address, usdc.mint, check.payment.paid);
    if (funds) return { ok: false, stage: "funds", id, check, funds };
  }
  const built = {
    creator: a.creator,
    args,
    metricAccount: metricAddress,
    curveConfig: curve?.at,
    poolAccounts: poolAt ?? undefined,
    questionGridSecs: grid,
  };
  const ix = await buildOpenCampaign({ ...built, usdc, coCreator: coCreatorSlot(co) });
  const message = await openingMessage(rpc, a.creator, ix, a.nonce); // behind its compute-unit limit (opening-budget.ts)
  const transaction = compileTransaction(message);
  const context = {
    priceExponent: readsFeed(choice.kind) ? check.priceExponent : undefined,
    terms: signedTerms(decoded, choice.tier),
  };
  const summary = summarizeMessage(transaction.messageBytes, {
    signer: a.creator.address,
    context,
    allow: a.nonce ? "advance" : undefined,
  });
  if (!summary.trusted)
    throw new Error(`the SDK built an opening its summary does not trust: ${summary.lines.join(" | ")}`);
  // The bound the summary read from the bytes is the bound this preparation chose (defence in depth, Sprint 37b).
  const said = usdc ? summary.unitsAtMost : summary.lamportsAtMost - summary.priorityFeeAtMost;
  if (said !== args.maxLamports) throw new Error("the summary's bound is not the opening's: nothing was signed");
  const simulation = await simulate(rpc, message);
  if (!simulation.ok) return { ok: false, stage: "simulation", id, check, simulation, summary };
  const [campaignRent, vaultRent, questionRent] = await Promise.all(
    [ACCOUNT_LEN.campaign, ACCOUNT_LEN.vault, ACCOUNT_LEN.questionMarker].map((len) => rentExemptMinimum(rpc, len)),
  );
  const debit = await openingDebitOf({
    rpc,
    currency,
    mint: decoded.usdcMint,
    paid: check.payment.paid,
    maxPayment: choice.tier === Tier.None ? 0n : args.maxLamports,
    networkFee: summary.networkFeeAtMost,
    rents: { campaign: campaignRent, vault: vaultRent, question: questionRent },
  });
  return {
    ok: true,
    stage: "ready",
    id,
    check,
    maxLamports: args.maxLamports,
    message,
    transaction,
    simulation,
    summary,
    debit,
  };
}

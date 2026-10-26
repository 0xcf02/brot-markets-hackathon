/**
 * Purpose: A-3 for an opening: re-read the config, the SOL/USD price account, the metric account, the
 *          campaign's address, its question marker and the chain's clock; quote the tier's payment and its
 *          `max_lamports`; check every rule of the opening with `validateOpenCampaign`, in the program's order; then
 *          build, summarise the very bytes the wallet signs, simulate, and show the whole debit (the payment, the
 *          three rents, the network fee) before the wallet. `ok` only when all of it passed.
 * Version: 0.4.1 (Sprint 25: `Tier.None` and a team key refused at the check; 0.4.0, Sprint 24: the tier at its exact
 *          price, the question marker, the schedule from the config)
 * Sprint:  05 (SDK); 24; 25
 *
 * The opening's id is drawn here when not given and returned: the client saves it before signing and reuses
 * it on a retry (T17, A-9). A quote the price refuses (a stale SOL/USD account, say) does not stop the checks:
 * they run with no payment bound and return the program's first refusal, which may come from an earlier row.
 */
import { compileTransaction, type Address, type Transaction, type TransactionSigner } from "@solana/kit";

import { ACCOUNT_LEN, Currency, Direction, ReaderKind, SOL_USD_ACCOUNT, Tier } from "../read/constants";
import { decodeGlobalConfig, openingParams, signedTerms, tierTerms } from "../read/accounts";
import { hexToBytes } from "../read/bytes";
import { curveConfigOf } from "../read/chain/dbc";
import { isRefusal } from "../read/errors";
import { U64_MAX } from "../read/math/integers";
import { questionKey } from "../read/math/question";
import { campaignAddress, configAddress, questionAddress, sponsoredPriceAddress, vaultAddress } from "../read/pdas";
import { assertDeploy } from "../read/program-data";
import { openingDebit, openingQuote, type OpeningDebit, type OpeningQuote } from "../read/quote";
import { fetchRaw, readChainTime, readEpochSchedule, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import {
  validateOpenCampaign,
  type OpenCampaignCheck,
  type OpenCampaignCheckInput,
} from "../read/validate/open-campaign";
import { buildOpenCampaign, randomCampaignId } from "./builders/campaign";
import { messageFor } from "./message";
import { simulate, type ReadyMessage, type Simulation } from "./simulate";
import { summarizeMessage, type MessageSummary } from "./summary";

/** What a creator chooses; the price, the fees, the share and the template are the tier's and the program's. */
export type OpeningChoice = {
  kind: ReaderKind;
  direction?: Direction;
  feedId?: Uint8Array | string;
  target: bigint;
  deadlineAt: bigint;
  epoch?: bigint;
  /** The account the kind reads; derived for the price kind. */
  metricAccount?: Address;
  /**
   * The tier paid at its exact price. Since Sprint 25 `Tier.None` stops at the check (`TierUnknown`), and a team key
   * before it (`TeamKeyOpensHouse`): the free openings have their own builders (`buildHouseOpenCampaign`,
   * `buildOpenWithCredit`).
   */
  tier: Tier;
};

type CheckedOpening = Extract<OpenCampaignCheck, { ok: true }>;

export type PreparedOpening =
  | { ok: false; stage: "check"; id: bigint; check: Extract<OpenCampaignCheck, { ok: false }> }
  | {
      ok: false;
      stage: "simulation";
      id: bigint;
      check: CheckedOpening;
      simulation: Simulation;
      summary: MessageSummary;
    }
  | {
      ok: true;
      stage: "ready";
      /** Save it before signing; a retry must reuse it. */
      id: bigint;
      check: CheckedOpening;
      maxLamports: bigint;
      message: ReadyMessage;
      /** The compiled, unsigned transaction: exactly the bytes `summary` describes. */
      transaction: Transaction;
      simulation: Simulation;
      summary: MessageSummary;
      debit: OpeningDebit;
    };

const read = async (rpc: SolanaRpc, at: Address) => ({ at, account: await fetchRaw(rpc, at) });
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
  voteStake?: bigint | null;
  /** A-8: the program deploy this client was built for (`null`: none known); checked first when given. */
  deploySlot?: bigint | null;
}): Promise<PreparedOpening> {
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const id = a.id ?? randomCampaignId();
  const { choice, rpc } = a;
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
  const key = questionKey({ ...choice, direction, epoch, metricAccount: metricAddress, currency: Currency.Sol }, grid);
  const questionAccount = await read(rpc, await questionAddress(key));
  // A graduation opening passes the config its pool names: the program refuses any other.
  const curveAt = choice.kind === ReaderKind.DbcGraduated ? curveConfigOf(metric.account) : null;
  const curve = curveAt ? await read(rpc, curveAt) : null;
  const [clock, epochSchedule] = await Promise.all([readChainTime(rpc), readEpochSchedule(rpc)]);
  let quote: OpeningQuote | null = null;
  let quoteRefused = false;
  if (choice.tier !== Tier.None && tierTerms(decoded, choice.tier) && solUsd.account) {
    try {
      const params = openingParams(decoded, choice.tier);
      quote = openingQuote({ params, solUsd: solUsd.account, clock, marginBps: a.marginBps });
    } catch (error) {
      if (!isRefusal(error)) throw error;
      quoteRefused = true;
    }
  }
  const args = {
    id,
    tier: choice.tier,
    kind: choice.kind,
    direction,
    feedId,
    target: choice.target,
    deadlineAt: choice.deadlineAt,
    maxLamports: quote?.maxLamports ?? (quoteRefused || choice.tier !== Tier.None ? U64_MAX : 0n),
    epoch,
    expectedParamsVersion: decoded.paramsVersion,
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
    curveConfigAddress: curve?.at,
    curveConfig: curve?.account ?? null,
  });
  if (!check.ok) return { ok: false, stage: "check", id, check };
  if (quoteRefused || (choice.tier !== Tier.None && quote === null)) {
    throw new Error("the quote refused an opening the checks accept: nothing was built");
  }
  const built = {
    creator: a.creator,
    args,
    metricAccount: metricAddress,
    curveConfig: curve?.at,
    questionGridSecs: grid,
  };
  const ix = await buildOpenCampaign(built);
  const message = await messageFor(rpc, a.creator, ix);
  const transaction = compileTransaction(message);
  const context = {
    priceExponent: choice.kind === ReaderKind.PriceTouch ? check.priceExponent : undefined,
    terms: signedTerms(decoded, choice.tier),
  };
  const summary = summarizeMessage(transaction.messageBytes, { signer: a.creator.address, context });
  if (!summary.trusted)
    throw new Error(`the SDK built an opening its summary does not trust: ${summary.lines.join(" | ")}`);
  const simulation = await simulate(rpc, message);
  if (!simulation.ok) return { ok: false, stage: "simulation", id, check, simulation, summary };
  const debit = openingDebit({
    payment: check.payment.paid,
    maxPayment: choice.tier === Tier.None ? 0n : args.maxLamports,
    campaignRent: await rentExemptMinimum(rpc, ACCOUNT_LEN.campaign),
    vaultRent: await rentExemptMinimum(rpc, ACCOUNT_LEN.vault),
    questionRent: await rentExemptMinimum(rpc, ACCOUNT_LEN.questionMarker),
    networkFee: summary.networkFeeAtMost,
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

/**
 * Purpose: A-3 for a kind 19 opening (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.2 and 8.2; FD 2026-11-24, the
 *          compact content): `cake_create` and the opening in ONE transaction, signed by the same wallet, so the Cake
 *          is fresh (same slot, same payer). Re-read the config, the SOL/USD price, the campaign, its vault, its Cake's
 *          address, each stake pool the question reads, the Clock sysvar (its epoch's start, for a pool question's
 *          pace) and the EpochSchedule sysvar; check `cake_create`'s rules then the opening's (`validateOpenCampaign`
 *          with the Cake, read/validate/cake-open.ts); build both, summarise the very bytes the wallet signs, simulate,
 *          and show the whole debit, the Cake's rent among the rents. `ok` only when all of it passed.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import {
  appendTransactionMessageInstruction,
  compileTransaction,
  type Address,
  type TransactionSigner,
} from "@solana/kit";

import { ACCOUNT_LEN, CLOCK_SYSVAR_ID, Currency, Direction, SOL_USD_ACCOUNT, Tier } from "../read/constants";
import { ACCOUNT_LEN_QUESTIONS } from "../read/constants-questions";
import { decodeGlobalConfig, signedTerms } from "../read/accounts";
import { cakeContentHash, cakeQuestionKey, expandedContent, storedSubjects, type CakeQuestion } from "../read/cake-key";
import { epochScheduleFromBytes } from "../read/chain/epoch";
import { campaignAddress, configAddress, questionAddress, vaultAddress } from "../read/pdas";
import { cakeAddress, ledgerRulesAddress } from "../read/pdas-questions";
import { cakeAsksLedger } from "../read/validate/cake-ledger";
import { assertDeploy } from "../read/program-data";
import { readChainTime, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import { validateOpenCampaign } from "../read/validate/open-campaign";
import { EPOCH_SCHEDULE_SYSVAR_ID } from "../read/constants";
import { buildCakeCreate } from "./builders/cake";
import { cakeLandingProblem, type PreparedCakeOpening } from "./cake-landing";
import { buildOpenCampaign, randomCampaignId } from "./builders/campaign";
import { messageFor } from "./message";
import { readAt as read } from "./prepare-open-reads";
import { openingBound, openingDebitOf, usdcFunds } from "./prepare-open-v1";
import { simulate, type ReadyMessage } from "./simulate";
import { summarizeMessage } from "./summary";

const shape = (x: { account: { owner: string; data: Uint8Array } | null }) =>
  x.account ? { owner: x.account.owner, dataLength: x.account.data.length } : null;

/** The Clock sysvar's `epoch_start_timestamp` (bytes 8 to 15, i64 little-endian). */
const epochStartOf = (data: Uint8Array) =>
  new DataView(data.buffer, data.byteOffset, data.byteLength).getBigInt64(8, true);

/** The content hash a Cake of `q` created at `now` holds, or `null` when a subject names no listed feed. */
function contentHashOf(q: CakeQuestion, now: bigint): Uint8Array | null {
  try {
    const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: q.answerCount ?? 2 };
    return cakeContentHash(counts, expandedContent(q, now), storedSubjects(q, "devnet"));
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

export async function prepareCakeOpening(a: {
  rpc: SolanaRpc;
  creator: TransactionSigner;
  question: CakeQuestion;
  tier: Tier;
  id?: bigint;
  marginBps?: number;
  /** A-8: the program deploy this client was built for; checked first when given. */
  deploySlot?: bigint | null;
}): Promise<PreparedCakeOpening> {
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const { rpc, question: q } = a;
  const id = a.id ?? randomCampaignId();
  const campaign = await campaignAddress(id);
  const cake = await cakeAddress(campaign);
  const currency = q.currency === Currency.Usdc ? Currency.Usdc : Currency.Sol;
  // An R3 question reads `LedgerRules`, never its programs (their addresses are all the program reads: ledger_birth.rs).
  const ledger = cakeAsksLedger(q);
  const pools = ledger ? [] : q.subjects.flatMap((s) => (s.pool ? [s.pool] : []));
  const [config, solUsd, campaignAccount, vaultAccount, clockSysvar, scheduleSysvar, rulesRead, ...poolReads] =
    await Promise.all([
      read(rpc, await configAddress()),
      read(rpc, SOL_USD_ACCOUNT),
      read(rpc, campaign),
      read(rpc, await vaultAddress(campaign)),
      read(rpc, CLOCK_SYSVAR_ID),
      read(rpc, EPOCH_SCHEDULE_SYSVAR_ID),
      ledger ? read(rpc, await ledgerRulesAddress()) : { account: null },
      ...pools.map((p) => read(rpc, p)),
    ]);
  if (!config.account) throw new Error("the program's config does not exist on this cluster");
  const decoded = decodeGlobalConfig(config.account);
  const clock = await readChainTime(rpc);
  // The content hash the Cake will hold and the key the opening's marker takes (devnet: the only build with kind 19);
  // a feed past the list has none, and the checks below refuse it (`FeedNotOnList`).
  const hash = contentHashOf(q, clock.unixTimestamp);
  const questionAccount = hash
    ? await read(rpc, await questionAddress(cakeQuestionKey(hash, currency)))
    : { account: null };
  const bound = openingBound({
    config: decoded,
    tier: a.tier,
    currency,
    solUsd: solUsd.account,
    clock,
    marginBps: a.marginBps,
  });
  const args = {
    id,
    tier: a.tier,
    kind: 19,
    direction: Direction.Above,
    feedId: new Uint8Array(32),
    target: 0n,
    deadlineAt: q.deadlineAt,
    maxLamports: bound.maxLamports,
    epoch: 0n,
    expectedParamsVersion: decoded.paramsVersion,
    currency,
  };
  const pace =
    clockSysvar.account && scheduleSysvar.account
      ? {
          epochStartTimestamp: epochStartOf(clockSysvar.account.data),
          epochSchedule: epochScheduleFromBytes(scheduleSysvar.account.data),
        }
      : undefined;
  const check = await validateOpenCampaign({
    signer: a.creator.address,
    args,
    config: decoded,
    clock,
    metricAddress: cake,
    metric: null,
    solUsd: solUsd.account,
    campaignAccount: shape(campaignAccount),
    vaultAccount: shape(vaultAccount),
    questionAccount: shape(questionAccount),
    cake: { question: q, pools: poolReads.map((p) => p.account), pace, ledgerRules: rulesRead.account },
  });
  if (!check.ok) return { ok: false, stage: "check", id, check };
  // Red team M3: an opening that could land past its question's time moving on (60 s) is not prepared.
  const pools0 = poolReads.map((p) => p.account);
  const retry = cakeLandingProblem({
    question: q,
    config: decoded,
    chain: clock,
    cluster: "devnet",
    pools: pools0,
    pace,
    ledgerRules: rulesRead.account,
  });
  if (retry) return { ok: false, stage: "timing", id, check, retry };
  if (!bound.quoted) throw new Error("the quote refused an opening the checks accept: nothing was built");
  const usdc = currency === Currency.Usdc ? { mint: decoded.usdcMint } : undefined;
  if (usdc) {
    const funds = await usdcFunds(rpc, a.creator.address, usdc.mint, check.payment.paid);
    if (funds) return { ok: false, stage: "funds", id, check, funds };
  }
  const create = await buildCakeCreate({ payer: a.creator, campaign, ask: { ...q, currency } });
  const open = await buildOpenCampaign({
    creator: a.creator,
    args: { ...args, contentHash: hash ?? undefined },
    metricAccount: cake,
    questionGridSecs: decoded.schedule.questionDeadlineGridSecs,
    usdc,
  });
  // One blockhash message, the creation first: the Cake must be fresh when the opening reads it (same slot, same payer).
  const message = appendTransactionMessageInstruction(open, await messageFor(rpc, a.creator, create)) as ReadyMessage;
  const transaction = compileTransaction(message);
  const context = { terms: signedTerms(decoded, a.tier), cluster: "devnet" as const };
  const summary = summarizeMessage(transaction.messageBytes, { signer: a.creator.address, context });
  if (!summary.trusted)
    throw new Error(`the SDK built a kind 19 opening its summary does not trust: ${summary.lines.join(" | ")}`);
  const said = usdc ? summary.unitsAtMost : summary.lamportsAtMost - summary.priorityFeeAtMost;
  if (said !== args.maxLamports) throw new Error("the summary's bound is not the opening's: nothing was signed");
  const simulation = await simulate(rpc, message);
  if (!simulation.ok) return { ok: false, stage: "simulation", id, check, simulation, summary };
  const lens = [ACCOUNT_LEN.campaign, ACCOUNT_LEN.vault, ACCOUNT_LEN.questionMarker, ACCOUNT_LEN_QUESTIONS.cake];
  const [campaignRent, vaultRent, questionRent, cakeRent] = await Promise.all(
    lens.map((n) => rentExemptMinimum(rpc, n)),
  );
  const debit = await openingDebitOf({
    rpc,
    currency,
    mint: decoded.usdcMint,
    paid: check.payment.paid,
    maxPayment: a.tier === Tier.None ? 0n : args.maxLamports,
    networkFee: summary.networkFeeAtMost,
    // The Cake's rent rides with the campaign's: both come back when the campaign closes and the Cake is released.
    rents: { campaign: campaignRent + cakeRent, vault: vaultRent, question: questionRent },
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
    cake,
  };
}

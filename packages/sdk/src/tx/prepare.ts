/**
 * Purpose: A-3 for a join: re-read the campaign, the config, the baker's entry, the metric account and the
 *          chain's clock through the RPC; check them with the SDK's mirror of the program's rules; build the
 *          instruction from the checked inputs; summarise the very bytes the wallet signs; simulate; and show
 *          the whole debit (amount, rents, network fee) before the wallet. `ok` only when all of it passed.
 * Version: 0.5.2 (Sprint 55 train fix: `cluster`, required on an R3 campaign; 0.5.1, Sprint 47: the baker checked against a kind 19 house demonstration's operators; 0.5.0, Sprint 37b: a USDC campaign's join, its mint read from its token vault, the baker's USDC account read
 *          first, the units apart in the debit; 0.4.1, Sprint 28's review: a Turbo of 0 refused at the check; 0.4.0,
 *          Sprint 28: the Turbo; 0.3.0, Sprint 11: A-8)
 * Sprint:  05 (SDK); 28; 37b; 47
 *
 * A refusal stops here, named as the program names it. The retry guard (A-9): the join is signed against the
 * baker's entry total, returned as `expectedEntryTotal`. Save it before signing; when the answer never comes,
 * pass it back on the retry, so a join that did land makes the retry refuse `EntryTotalMismatch` instead of
 * adding a second entry (entries cannot be withdrawn). Left out, the total is read now. A USDC join's amount, Turbo
 * and entry total are units; its debit's `usdc` holds them, and `amount`, `turbo` and `total` are then lamports only.
 */
import { compileTransaction, type Address, type Transaction, type TransactionSigner } from "@solana/kit";

import { ACCOUNT_LEN, Currency, Side } from "../read/constants";
import type { Cluster } from "../read/clusters";
import { decodeCampaign, decodeEntry, decodeGlobalConfig } from "../read/accounts";
import { decodeTokenAccount } from "../read/chain/token-account";
import { U32_MAX } from "../read/math/integers";
import { configAddress, entryAddress, vaultTokenAddress } from "../read/pdas";
import { ledgerRulesAddress } from "../read/pdas-questions";
import { assertDeploy } from "../read/program-data";
import { fetchRaw, readChainTime, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import { isR3Campaign } from "../read/validate/demo-join";
import { checkJoin, type JoinCheck } from "../read/validate/join";
import { buildJoinCampaign } from "./builders/campaign";
import { messageFor } from "./message";
import { clusterContext, requireR3Cluster } from "./prepare-r3";
import { usdcFunds, type FundsShort } from "./prepare-open-v1";
import { simulate, type ReadyMessage, type Simulation } from "./simulate";
import { summarizeMessage, type MessageSummary } from "./summary";
import { cakesFor } from "./summary-sides";

/** The most slippage a join accepts: the program refuses it if its return estimate falls 20% or more. */
export const MAX_SLIPPAGE_BPS = 2_000;

type CheckedJoin = Extract<JoinCheck, { ok: true }>;

/** A USDC join's units (Sprint 37b): the entry and its Turbo, from the baker's USDC account of the campaign's mint. */
export type UsdcJoinDebit = { mint: Address; amount: bigint; turbo: bigint; units: bigint };

export type PreparedJoin =
  | { ok: false; stage: "check"; check: Extract<JoinCheck, { ok: false }> }
  /** Sprint 37b: the baker's USDC account cannot pay the entry and its Turbo. */
  | { ok: false; stage: "funds"; check: CheckedJoin; funds: FundsShort }
  | { ok: false; stage: "simulation"; check: CheckedJoin; simulation: Simulation; summary: MessageSummary }
  | {
      ok: true;
      stage: "ready";
      check: CheckedJoin;
      /** The entry total the join is signed against: save it before signing, pass it back on a retry. */
      expectedEntryTotal: bigint;
      minReturnBps: number;
      message: ReadyMessage;
      /** The compiled, unsigned transaction: exactly the bytes `summary` describes. */
      transaction: Transaction;
      simulation: Simulation;
      summary: MessageSummary;
      /** What leaves the baker's wallet: the entry, its Turbo (0 without), the rents of the join's record (and of the
       * entry, on the first join; both come back when the campaign settles) and the network fee. In USDC the entry
       * and its Turbo are `usdc`'s units, and `amount` and `turbo` 0. */
      debit: { amount: bigint; turbo: bigint; rents: bigint; networkFee: bigint; total: bigint; usdc?: UsdcJoinDebit };
    };

/** A USDC campaign's mint: the one its token vault holds (the campaign stores none; Sprint 29b lets the config's change). */
export async function campaignMint(rpc: SolanaRpc, campaign: Address): Promise<Address> {
  const vault = decodeTokenAccount(await fetchRaw(rpc, await vaultTokenAddress(campaign)));
  if (!vault) throw new Error(`the USDC campaign ${campaign} has no token vault`);
  return vault.mint;
}

/**
 * A join, prepared: `minReturnBps` is the current estimate less `slippageBps` of it (default 1%, at most
 * 20%), so the program refuses the join if the pot moves against the baker by more than that.
 */
export async function prepareJoin(a: {
  rpc: SolanaRpc;
  baker: TransactionSigner;
  campaign: Address;
  side: Side;
  /** Lamports in a SOL campaign, USDC units in a USDC one. */
  amount: bigint;
  slippageBps?: number;
  /** On a retry: the `expectedEntryTotal` saved from the first attempt. */
  expectedEntryTotal?: bigint;
  /** Sprint 28: add the Turbo; its exact surcharge at the campaign's copied rate is signed as `max_turbo_lamports`. */
  turbo?: boolean;
  /** A-8: the program deploy (ProgramData's slot) this client was built for; `null` when it knows none. Given, the
   * preparation throws `ProgramUpgraded` unless the program's last deploy is that one. Left out, nothing is checked. */
  deploySlot?: bigint | null;
  /** The cluster this client talks to: REQUIRED (`"devnet"`) for a join on an R3 campaign, which the summary trusts there alone (D-3); else passed to the summary when given. */
  cluster?: Cluster;
}): Promise<PreparedJoin> {
  const slippageBps = a.slippageBps ?? 100;
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > MAX_SLIPPAGE_BPS) {
    throw new RangeError(`slippageBps must be an integer from 0 to ${MAX_SLIPPAGE_BPS}`);
  }
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const [campaignRaw, configRaw, entryRaw] = await Promise.all([
    fetchRaw(a.rpc, a.campaign),
    fetchRaw(a.rpc, await configAddress()),
    fetchRaw(a.rpc, await entryAddress(a.campaign, a.baker.address)),
  ]);
  if (!campaignRaw || !configRaw) throw new Error("the campaign or the config does not exist");
  const campaign = decodeCampaign(campaignRaw);
  const entry = entryRaw && entryRaw.data.length > 0 ? decodeEntry(entryRaw) : null;
  const metric = await fetchRaw(a.rpc, campaign.metricAccount);
  if (!metric) throw new Error(`the metric account ${campaign.metricAccount} does not exist`);
  const chain = await readChainTime(a.rpc);
  const config = decodeGlobalConfig(configRaw);
  // Sprint 55's fix round: an R3 campaign's join reads `LedgerRules` and refuses the poster; the account is fetched here (null when it does not exist).
  const r3 = isR3Campaign(campaign, metric);
  requireR3Cluster(r3, a.cluster, "join");
  const ledgerRules = r3 ? await fetchRaw(a.rpc, await ledgerRulesAddress()) : undefined;
  // Sprint 47: the baker, so a kind 19 house demonstration refuses its operators here as the join would.
  const input = {
    campaign,
    config,
    entry,
    metric,
    chain,
    side: a.side,
    amount: a.amount,
    baker: a.baker.address,
    ledgerRules,
  };
  // The campaign's rate never changes after its opening, so the exact surcharge is the bound the baker signs; a Turbo
  // asked for whose surcharge would be 0 stops here (`TurboTooSmall`), never signed as a bound of 0.
  const check = checkJoin({ ...input, expectedEntryTotal: a.expectedEntryTotal, turbo: a.turbo ?? false });
  if (!check.ok) return { ok: false, stage: "check", check };
  const usdc = campaign.currency === Currency.Usdc ? { mint: await campaignMint(a.rpc, a.campaign) } : undefined;
  if (usdc) {
    const funds = await usdcFunds(a.rpc, a.baker.address, usdc.mint, a.amount + check.turbo);
    if (funds) return { ok: false, stage: "funds", check, funds };
  }
  const estimate = (check.estimateBps * BigInt(10_000 - slippageBps)) / 10_000n;
  const minReturnBps = Number(estimate > BigInt(U32_MAX) ? BigInt(U32_MAX) : estimate);
  const ix = await buildJoinCampaign({
    baker: a.baker,
    campaign: a.campaign,
    metricAccount: campaign.metricAccount,
    side: a.side,
    amount: a.amount,
    minReturnBps,
    expectedEntryTotal: check.expectedEntryTotal,
    joinIndex: check.joinIndex,
    maxTurboLamports: check.turbo,
    usdc,
    r3,
  });
  const message = await messageFor(a.rpc, a.baker, ix);
  const transaction = compileTransaction(message);
  // Sprint 47's fix round: a kind 19 join names the answer its side backs, from the Cake read above.
  const context = {
    ...{ campaigns: new Map([[a.campaign as string, campaign]]), cakes: cakesFor(campaign, metric) },
    ...clusterContext(a.cluster),
  };
  const summary = summarizeMessage(transaction.messageBytes, { signer: a.baker.address, context });
  if (!summary.trusted)
    throw new Error(`the SDK built a join its summary does not trust: ${summary.lines.join(" | ")}`);
  // The bound the summary read from the bytes is the debit shown (defence in depth, Sprint 37b).
  const said = usdc ? summary.unitsAtMost : summary.lamportsAtMost - summary.priorityFeeAtMost;
  if (said !== a.amount + check.turbo) throw new Error("the summary's bound is not the join's: nothing was signed");
  const simulation = await simulate(a.rpc, message);
  if (!simulation.ok) return { ok: false, stage: "simulation", check, simulation, summary };
  const joinRent = await rentExemptMinimum(a.rpc, ACCOUNT_LEN.join);
  const rents = joinRent + (entry ? 0n : await rentExemptMinimum(a.rpc, ACCOUNT_LEN.entry));
  const fee = summary.networkFeeAtMost;
  const [amount, turbo] = usdc ? [0n, 0n] : [a.amount, check.turbo];
  const units = usdc
    ? { usdc: { mint: usdc.mint, amount: a.amount, turbo: check.turbo, units: a.amount + check.turbo } }
    : {};
  return {
    ok: true,
    stage: "ready",
    check,
    expectedEntryTotal: check.expectedEntryTotal,
    minReturnBps,
    message,
    transaction,
    simulation,
    summary,
    debit: { amount, turbo, rents, networkFee: fee, total: amount + turbo + rents + fee, ...units },
  };
}

/**
 * Purpose: A-3 for an added prize (Sprint 26; V5-PROGRAM-SPEC 1.0.5 section 5.5): re-read the campaign, the config, what
 *          is at the sponsor's `PrizeSponsor` address, the SOL/USD account and the chain's clock through the RPC; quote the
 *          charge and its `max_lamports`; check them with `checkSponsorPrize`, in the program's order; build from the
 *          checked inputs, bound to the creation rules' version (read, or a retry's saved one); summarise the signed
 *          bytes; simulate; and show the whole debit (the charge, the rent, the network fee) before the wallet. `ok` only
 *          when all of it passed. Since 2026-11-11 a USDC campaign's prize too (the founders' go): its charge in units
 *          from the sponsor's own USDC account of the campaign's mint (`funds` when it cannot pay, nothing built), the
 *          token tail, and the debit's units apart from the lamports (the rent and the fee only).
 * Version: 0.1.0 (USDC; 0.0.1, Sprint 26)
 * Sprint:  26 (sponsorship by added prizes); USDC on devnet
 *
 * The retry guard (A-9): a wallet adds one prize to a campaign, so a retried add whose first try landed is refused
 * (`SponsorAlreadyAdded`) instead of charging twice. Save `expectedParamsVersion` and `maxLamports` before signing and
 * pass them back: creation rules that moved stop the retry at the check (`CreationParamsChanged`), and the bound signed
 * never exceeds the one approved. A quote the price refuses does not stop the checks: they run with no bound and return
 * the program's first refusal in its order (the judge, say, before the price).
 */
import { compileTransaction, type Address, type Transaction, type TransactionSigner } from "@solana/kit";

import { decodeCampaign, decodeGlobalConfig } from "../read/accounts";
import { ACCOUNT_LEN, Currency, SOL_USD_ACCOUNT, SYSTEM_PROGRAM_ID } from "../read/constants";
import { isRefusal } from "../read/errors";
import { U32_MAX, U64_MAX } from "../read/math/integers";
import { configAddress, prizeSponsorAddress } from "../read/pdas";
import { sponsorPrizeQuote, type SponsorPrizeQuote } from "../read/prize-quote";
import { assertDeploy } from "../read/program-data";
import { fetchRaw, readChainTime, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import { checkSponsorPrize, type SponsorPrizeCheck } from "../read/validate/sponsor-prize";
import { buildSponsorAddPrize } from "./builders/prizes";
import { messageFor } from "./message";
import { campaignMint } from "./prepare";
import { usdcFunds, type FundsShort } from "./prepare-open-v1";
import { simulate, type ReadyMessage, type Simulation } from "./simulate";
import { summarizeMessage, type MessageSummary } from "./summary";

type CheckedSponsorPrize = Extract<SponsorPrizeCheck, { ok: true }>;

/** What leaves the sponsor's wallet: the charge now and at most, the `PrizeSponsor`'s rent (back at settlement), the
 * network fee. */
export type SponsorPrizeDebit = {
  payment: bigint;
  maxPayment: bigint;
  rent: bigint;
  networkFee: bigint;
  total: bigint;
  maxTotal: bigint;
  /** A USDC campaign's prize (2026-11-11): its units apart; `payment` and `maxPayment` are then 0 lamports. */
  usdc?: { mint: Address; units: bigint; maxUnits: bigint };
};

export type PreparedSponsorPrize =
  | { ok: false; stage: "check"; check: Extract<SponsorPrizeCheck, { ok: false }> }
  /** A USDC prize whose sponsor's USDC account cannot pay it: nothing was built. */
  | { ok: false; stage: "funds"; check: CheckedSponsorPrize; funds: FundsShort }
  | { ok: false; stage: "simulation"; check: CheckedSponsorPrize; simulation: Simulation; summary: MessageSummary }
  | {
      ok: true;
      stage: "ready";
      check: CheckedSponsorPrize;
      /** The creation rules' version it is signed under: save it before signing, pass it back on a retry. */
      expectedParamsVersion: number;
      maxLamports: bigint;
      message: ReadyMessage;
      /** The compiled, unsigned transaction: exactly the bytes `summary` describes. */
      transaction: Transaction;
      simulation: Simulation;
      summary: MessageSummary;
      /** The rent is at most this: an address someone funded in advance needs less. */
      debit: SponsorPrizeDebit;
    };

/** The quote now, or `null` when the price or the creator's minimum refuses it (the checks then name the refusal). */
function quoteOrNull(quote: () => SponsorPrizeQuote): SponsorPrizeQuote | null {
  try {
    return quote();
  } catch (error) {
    if (isRefusal(error)) return null;
    throw error;
  }
}

/** An added prize of US$`usd`, prepared: `maxLamports` is the charge now plus `marginBps` (default 1%), never above a
 * retry's saved bound. */
export async function prepareSponsorPrize(a: {
  rpc: SolanaRpc;
  sponsor: TransactionSigner;
  campaign: Address;
  usd: bigint;
  marginBps?: number;
  /** On a retry, as saved from the first attempt: the creation rules' version and the bound. */
  expectedParamsVersion?: number;
  maxLamports?: bigint;
  /** A-8: the program deploy this client was built for (`null`: none known); checked first when given. */
  deploySlot?: bigint | null;
}): Promise<PreparedSponsorPrize> {
  const saved = a.expectedParamsVersion;
  if (saved !== undefined && !(Number.isInteger(saved) && saved >= 0 && saved <= U32_MAX))
    throw new RangeError("expectedParamsVersion must be a u32");
  const ceiling = a.maxLamports ?? U64_MAX;
  if (ceiling < 0n || ceiling > U64_MAX) throw new RangeError("maxLamports must be a u64");
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const [campaignRaw, configRaw, prizeSponsor, solUsdRaw] = await Promise.all([
    fetchRaw(a.rpc, a.campaign),
    fetchRaw(a.rpc, await configAddress()),
    fetchRaw(a.rpc, await prizeSponsorAddress(a.campaign, a.sponsor.address)),
    fetchRaw(a.rpc, SOL_USD_ACCOUNT),
  ]);
  if (!campaignRaw || !configRaw) throw new Error("the campaign or the config does not exist");
  const campaign = decodeCampaign(campaignRaw);
  const config = decodeGlobalConfig(configRaw);
  const solUsd = solUsdRaw ?? { address: SOL_USD_ACCOUNT, owner: SYSTEM_PROGRAM_ID, data: new Uint8Array() };
  const chain = await readChainTime(a.rpc);
  const isCreator = a.sponsor.address === campaign.creator;
  const quote = quoteOrNull(() =>
    sponsorPrizeQuote({
      rules: { maxPriceAge: config.params.maxPriceAge, maxPriceConfBps: config.params.maxPriceConfBps },
      usd: a.usd,
      sponsorPrizeBps: campaign.sponsorPrizeBps,
      solUsd,
      clock: chain,
      creatorMinLamports: isCreator ? campaign.minEntryLamports : null,
      marginBps: a.marginBps,
      currency: campaign.currency,
    }),
  );
  const maxLamports = quote && quote.maxLamports < ceiling ? quote.maxLamports : ceiling;
  const signedVersion = saved ?? config.paramsVersion;
  const check = checkSponsorPrize({
    campaign,
    config,
    sponsor: a.sponsor.address,
    prizeSponsor,
    solUsd,
    chain,
    usd: a.usd,
    maxLamports,
    expectedParamsVersion: signedVersion,
  });
  if (!check.ok) return { ok: false, stage: "check", check };
  if (!quote) throw new Error("the quote refused a prize the checks accept: nothing was built");
  // 2026-11-11: a USDC campaign's prize, from the sponsor's own USDC account of the campaign's mint, checked first.
  const usdc = campaign.currency === Currency.Usdc ? { mint: await campaignMint(a.rpc, a.campaign) } : undefined;
  if (usdc) {
    const funds = await usdcFunds(a.rpc, a.sponsor.address, usdc.mint, check.charge.paid);
    if (funds) return { ok: false, stage: "funds", check, funds };
  }
  const ix = await buildSponsorAddPrize({
    sponsor: a.sponsor,
    campaign: a.campaign,
    usd: a.usd,
    maxLamports,
    expectedParamsVersion: signedVersion,
    usdc,
  });
  const message = await messageFor(a.rpc, a.sponsor, ix);
  const transaction = compileTransaction(message);
  const context = { campaigns: new Map([[a.campaign as string, campaign]]) };
  const summary = summarizeMessage(transaction.messageBytes, { signer: a.sponsor.address, context });
  if (!summary.trusted)
    throw new Error(`the SDK built an added prize its summary does not trust: ${summary.lines.join(" | ")}`);
  // As a join's and an opening's (the reviews' L-1): the units the signed bytes allow are the debit shown, exactly.
  if (usdc && summary.unitsAtMost !== maxLamports)
    throw new Error("the summary's USDC bound is not the prize's: nothing was built for the wallet");
  const simulation = await simulate(a.rpc, message);
  if (!simulation.ok) return { ok: false, stage: "simulation", check, simulation, summary };
  const rent = await rentExemptMinimum(a.rpc, ACCOUNT_LEN.prizeSponsor);
  const fee = summary.networkFeeAtMost;
  // In USDC the charge is units: the lamports leaving the wallet are the rent and the fee only.
  const [paid, most] = usdc ? [0n, 0n] : [check.charge.paid, maxLamports];
  const units = usdc ? { usdc: { mint: usdc.mint, units: check.charge.paid, maxUnits: maxLamports } } : {};
  return {
    ok: true,
    stage: "ready",
    check,
    expectedParamsVersion: signedVersion,
    maxLamports,
    message,
    transaction,
    simulation,
    summary,
    debit: {
      payment: paid,
      maxPayment: most,
      rent,
      networkFee: fee,
      total: paid + rent + fee,
      maxTotal: most + rent + fee,
      ...units,
    },
  };
}

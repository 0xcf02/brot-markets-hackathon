/**
 * Purpose: A-3 for a pot's opening (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.1, 7.1, 7.9 and 8.2): re-read the config,
 *          the SOL/USD price, the opener's credits record, the pot, its vault, its Cake and its marker at the addresses
 *          the question's key names, and the chain's clock; check the opening with the SDK's mirror of the program's rules
 *          (`validatePotOpen`); build the one instruction (`pot_open` paid or with a credit, or the house's
 *          `house_pot_open`); summarise the very bytes the wallet signs; simulate; and show the whole debit, the Cake's
 *          rent among the rents. `ok` only when the checks, the summary and the simulation all passed.
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot in the SDK)
 *
 * The question's key holds the opening on the 300 s grid for F4, so an opening prepared just before a boundary could land
 * on another key: the preparation checks the opening again a margin later (`CAKE_LANDING_MARGIN_SECS`) and, when the key
 * moves or a check that passed would refuse, stops with `timing`, "try again in a minute" (red team M3, as kind 19's). The
 * SOL/USD price is read at the time of the preparation in both runs. A review step never signs an older draft: the
 * message is built from the checks of this very call.
 */
import { compileTransaction, type Address, type Transaction, type TransactionSigner } from "@solana/kit";

import { decodeGlobalConfig, decodeOpeningCredits, signedTerms } from "../read/accounts";
import { ACCOUNT_LEN, Currency, PROGRAM_ID, SOL_USD_ACCOUNT, SYSTEM_PROGRAM_ID, Tier } from "../read/constants";
import { Format, SubjectSource } from "../idl/generated/types";
import { ACCOUNT_LEN_QUESTIONS } from "../read/constants-questions";
import { bytesToHex } from "../read/bytes";
import { configAddress, creditsAddress, questionAddress } from "../read/pdas";
import { potAddress, potCakeAddress, potVaultAddress } from "../read/pdas-questions";
import type { PotAsk } from "../read/pot-ask";
import { potKeyOf } from "../read/pot-key";
import { assertDeploy } from "../read/program-data";
import type { OpeningDebit } from "../read/quote";
import { readChainTime, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import {
  validatePotOpen,
  type PotOpenCheck,
  type PotOpenCheckInput,
  type PotOpenPath,
} from "../read/validate/pot-open";
import { isStampsAsk } from "../read/validate/pot-shape-stamps";
import { buildHousePotOpen, buildPotOpen } from "./builders/pot";
import { levelAccountOf } from "./builders/pot-question";
import { CAKE_LANDING_MARGIN_SECS, CAKE_TRY_AGAIN, laterChain } from "./cake-landing";
import { messageFor } from "./message";
import { PotPreparationError } from "./prepare-pot-error";
import { readAt as read, readPace } from "./prepare-open-reads";
import { openingBound, openingDebitOf, usdcFunds, type FundsShort, type UsdcDebit } from "./prepare-open-v1";
import { simulate, type ReadyMessage, type Simulation } from "./simulate";
import { summarizeMessage, type MessageSummary } from "./summary";

type Checked = Extract<PotOpenCheck, { ok: true }>;

export type PreparedPotOpening =
  | { ok: false; stage: "check"; check: Extract<PotOpenCheck, { ok: false }> }
  /** The opening could land after the question's time moves on: prepare again in a minute. */
  | { ok: false; stage: "timing"; check: Checked; retry: string }
  | { ok: false; stage: "funds"; check: Checked; funds: FundsShort }
  | { ok: false; stage: "simulation"; check: Checked; simulation: Simulation; summary: MessageSummary }
  | {
      ok: true;
      stage: "ready";
      check: Checked;
      /** The signed bound: lamports for SOL, units for USDC; 0 for a credit or a house opening. */
      maxLamports: bigint;
      message: ReadyMessage;
      transaction: Transaction;
      simulation: Simulation;
      summary: MessageSummary;
      debit: OpeningDebit & { usdc?: UsdcDebit };
    };

const shape = (x: { account: { owner: string; data: Uint8Array } | null }) =>
  x.account ? { owner: x.account.owner, dataLength: x.account.data.length } : null;

/** The opening's key at chain time `now`; `null` when a subject names no listed feed (the checks refuse it). */
function keyAt(ask: PotAsk, currency: Currency, now: bigint): Uint8Array | null {
  try {
    return potKeyOf(ask, currency, now, "devnet");
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** `CAKE_TRY_AGAIN` when an opening that passed now would not land as prepared a margin later, else `null`. */
async function landingProblem(input: PotOpenCheckInput, now: Checked): Promise<string | null> {
  // The later time at the fastest pace the program assumes, the epoch the next one when the slot reaches its first (a Clock question).
  const chain = laterChain(input.chain, input.pace ?? undefined);
  const later = await validatePotOpen({ ...input, chain, readPriceAt: input.chain });
  return later.ok && bytesToHex(later.questionKey) === bytesToHex(now.questionKey) ? null : CAKE_TRY_AGAIN;
}

export async function preparePotOpening(a: {
  rpc: SolanaRpc;
  /** The wallet that signs and pays: the creator of a wallet's pot, the house opener or a team key of a house pot. */
  opener: TransactionSigner;
  ask: PotAsk;
  /** `paid` (the default), `credit` (one partner credit of `tier`) or `house` (free, the house's). */
  path?: PotOpenPath;
  /** The tier a wallet's opening is of; ignored by a house pot. */
  tier?: Tier;
  currency?: Currency;
  /** A house demonstration's operator keys, at most two. */
  operators?: readonly Address[];
  marginBps?: number;
  /** A-8: the program deploy this client was built for; checked first when given. */
  deploySlot?: bigint | null;
}): Promise<PreparedPotOpening> {
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const { rpc, ask } = a;
  const path = a.path ?? "paid";
  const tier = path === "house" ? Tier.None : (a.tier ?? Tier.Loaf);
  const currency = a.currency === Currency.Usdc ? Currency.Usdc : Currency.Sol;
  const chain = await readChainTime(rpc);
  const key = keyAt(ask, currency, chain.unixTimestamp) ?? new Uint8Array(32);
  const pot = await potAddress(key);
  const [config, solUsd, credits, ...made] = await Promise.all([
    read(rpc, await configAddress()),
    read(rpc, SOL_USD_ACCOUNT),
    read(rpc, await creditsAddress(a.opener.address)),
    ...[pot, await potVaultAddress(pot), await potCakeAddress(pot), await questionAddress(key)].map((at) =>
      read(rpc, at),
    ),
  ]);
  if (!config.account) throw new Error("the program's config does not exist on this cluster");
  const decoded = decodeGlobalConfig(config.account);
  const bound = openingBound({
    config: decoded,
    tier,
    currency,
    solUsd: solUsd.account,
    clock: chain,
    marginBps: a.marginBps,
  });
  const maxLamports = path === "paid" ? bound.maxLamports : 0n;
  // F5: a price question passes its feed's own price account (read as it stands; a missing one reads as no account), a Clock
  // question reads the pace; neither is read for any other question.
  const liveAt = await levelAccountOf(ask).catch(() => null);
  const liveRead = liveAt ? await read(rpc, liveAt) : null;
  const live = liveAt
    ? (liveRead?.account ?? { address: liveAt, owner: SYSTEM_PROGRAM_ID, data: new Uint8Array(0) })
    : null;
  const pace =
    ask.format === Format.Ranges && ask.subjects[0]?.source === SubjectSource.Clock ? await readPace(rpc) : null;
  // F4 on DBC stamps (question 68): each subject's curve is read as it stands; one that is not there reads as an empty
  // account of the System Program's, which the program refuses as it refuses any account that is not a DBC pool.
  const curves = isStampsAsk(ask)
    ? await Promise.all(
        ask.subjects.map(async (s) => {
          if (!s.account) return null;
          const got = (await read(rpc, s.account)).account;
          return got ?? { address: s.account, owner: SYSTEM_PROGRAM_ID, data: new Uint8Array(0) };
        }),
      )
    : undefined;
  const input: PotOpenCheckInput = {
    signer: a.opener.address,
    path,
    ask,
    tier,
    currency,
    maxLamports,
    expectedParamsVersion: decoded.paramsVersion,
    config: decoded,
    chain,
    live,
    pace,
    curves,
    operators: a.operators,
    solUsd: solUsd.account,
    credits: credits.account && credits.account.owner === PROGRAM_ID ? decodeOpeningCredits(credits.account) : null,
    accounts: { pot: shape(made[0]!), vault: shape(made[1]!), cake: shape(made[2]!), question: shape(made[3]!) },
  };
  const check = await validatePotOpen(input);
  if (!check.ok) return { ok: false, stage: "check", check };
  const retry = await landingProblem(input, check);
  if (retry) return { ok: false, stage: "timing", check, retry };
  if (path === "paid" && !bound.quoted)
    throw new Error("the quote refused an opening the checks accept: nothing was built");
  const usdc = currency === Currency.Usdc ? { mint: decoded.usdcMint } : undefined;
  if (usdc && path === "paid") {
    const funds = await usdcFunds(rpc, a.opener.address, usdc.mint, check.payment.paid);
    if (funds) return { ok: false, stage: "funds", check, funds };
  }
  const common = { ask, questionKey: check.questionKey, expectedParamsVersion: decoded.paramsVersion, usdc };
  const ix =
    path === "house"
      ? await buildHousePotOpen({ opener: a.opener, operators: a.operators, ...common })
      : await buildPotOpen({ creator: a.opener, tier, credit: path === "credit", maxLamports, ...common });
  const message = await messageFor(rpc, a.opener, ix);
  const transaction = compileTransaction(message);
  // A wallet's opening says what its price becomes from the terms the config holds now (the version the bytes bind).
  const terms = path === "house" ? undefined : signedTerms(decoded, tier);
  const summary = summarizeMessage(transaction.messageBytes, {
    signer: a.opener.address,
    context: { cluster: "devnet", terms },
  });
  if (!summary.trusted) throw new PotPreparationError("opening", summary.lines.join(" | "));
  const said = usdc ? summary.unitsAtMost : summary.lamportsAtMost - summary.priorityFeeAtMost;
  if (said !== maxLamports) throw new Error("the summary's bound is not the opening's: nothing was signed");
  const simulation = await simulate(rpc, message);
  if (!simulation.ok) return { ok: false, stage: "simulation", check, simulation, summary };
  const lens = [ACCOUNT_LEN_QUESTIONS.pot, ACCOUNT_LEN_QUESTIONS.cake, ACCOUNT_LEN.vault, ACCOUNT_LEN.questionMarker];
  const [potRent, cakeRent, vaultRent, questionRent] = await Promise.all(lens.map((n) => rentExemptMinimum(rpc, n)));
  const debit = await openingDebitOf({
    rpc,
    currency,
    mint: decoded.usdcMint,
    paid: check.payment.paid,
    maxPayment: maxLamports,
    networkFee: summary.networkFeeAtMost,
    // The Cake's rent rides with the pot's: both come back when the pot closes.
    rents: { campaign: potRent! + cakeRent!, vault: vaultRent!, question: questionRent! },
  });
  return { ok: true, stage: "ready", check, maxLamports, message, transaction, simulation, summary, debit };
}

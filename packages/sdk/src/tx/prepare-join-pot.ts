/**
 * Purpose: A-3 for a pot's join (QUESTION-FORMATS-SPEC 1.0.5 sections 4.3, 7.1 and 7.5): re-read the pot, its Cake, the
 *          config, the baker's entry on the answer and the chain's clock; check the join with the SDK's mirror of the
 *          program's rules (`checkPotJoin`); build `pot_join` from the checked inputs; summarise the very bytes the wallet
 *          signs; simulate; and show the whole debit (the amount, the Turbo, the rents of the join's record and, on a
 *          first join to the answer, of the entry, and the network fee). `ok` only when all of it passed.
 * Version: 0.2.0 (Sprint 50: the floor is signed for the join as it may land a margin later, I2; the summary's lines stay in
 *          `PotPreparationError.detail`, L1; 0.1.1, the estimate comment says it is weighted; 0.1.0)
 * Sprint:  49 (lane qw: the pot in the SDK)
 *
 * The retry guard (A-9), as a campaign's: the join is signed against the baker's entry total on the answer, returned as
 * `expectedEntryTotal`. Save it before signing; when the answer never comes, pass it back on the retry, so a join that did
 * land makes the retry refuse `EntryTotalMismatch` instead of adding a second entry. Left out, the total is read now. A
 * USDC pot's amount, Turbo and total are units, and the mint is the pot's own. A voucher join (58) is built by
 * `buildPotVoucherJoin`, not prepared here, as a campaign's is not.
 */
import { compileTransaction, type Address, type Transaction, type TransactionSigner } from "@solana/kit";

import { decodeGlobalConfig } from "../read/accounts";
import { decodePot, decodePotEntry } from "../read/accounts-questions";
import { viewCake } from "../read/cake";
import { Currency } from "../read/constants";
import { ACCOUNT_LEN_QUESTIONS } from "../read/constants-questions";
import { potAnswerNames } from "../read/pot-answers";
import { U32_MAX } from "../read/math/integers";
import { configAddress } from "../read/pdas";
import { potCakeAddress, potEntryAddress } from "../read/pdas-questions";
import { assertDeploy } from "../read/program-data";
import { fetchRaw, readChainTime, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import { checkPotJoin, type PotJoinCheck } from "../read/validate/pot-join";
import { raceJoinAccounts } from "../read/validate/pot-join-race";
import { buildPotJoin } from "./builders/pot-join";
import { messageFor } from "./message";
import { PotPreparationError } from "./prepare-pot-error";
import { CAKE_LANDING_MARGIN_SECS } from "./cake-landing";
import { guessOfMessage } from "./guess-of-message";
import { MAX_SLIPPAGE_BPS, type PreparedJoin } from "./prepare";
import { usdcFunds, type FundsShort } from "./prepare-open-v1";
import { simulate, type ReadyMessage, type Simulation } from "./simulate";
import { summarizeMessage, type MessageSummary } from "./summary";

type Checked = Extract<PotJoinCheck, { ok: true }>;
export type PreparedPotJoin =
  | { ok: false; stage: "check"; check: Extract<PotJoinCheck, { ok: false }> }
  | { ok: false; stage: "funds"; check: Checked; funds: FundsShort }
  | { ok: false; stage: "simulation"; check: Checked; simulation: Simulation; summary: MessageSummary }
  | {
      ok: true;
      stage: "ready";
      check: Checked;
      /** The entry total the join is signed against: save it before signing, pass it back on a retry. */
      expectedEntryTotal: bigint;
      /** The answer the bytes name and its own text from the Cake the join was prepared on (`null` where it names none), so
       * a review says "BTC", not only "answer 0 (counted from 0)". */
      answer: number;
      answerName: string | null;
      /** A typed guess pot's guess, read back from the compiled message the wallet signs (`null` on any other pot): a review says this, never the typed text. */
      guess: bigint | null;
      minReturnBps: number;
      message: ReadyMessage;
      transaction: Transaction;
      simulation: Simulation;
      summary: MessageSummary;
      /** As a campaign's join: the entry, its Turbo, the rents (the join's record, and the entry's on a first join to the
       * answer), the network fee; in USDC the entry and its Turbo are `usdc`'s units. */
      debit: Extract<PreparedJoin, { ok: true }>["debit"];
    };

/**
 * A pot join, prepared: `minReturnBps` is the current estimate less `slippageBps` of it (default 1%, at most 20%), so the
 * program refuses the join if the pot moves against the baker by more than that. The estimate is the program's floor (`pot_estimate_bps`): the join is weighed by its own time (`curve_weight` at the
 * preparation's chain time), so a slow signature in the falling half can land on a lower floor and be refused as
 * `ReturnBelowMinimum` rather than short-paid.
 */
export async function preparePotJoin(a: {
  rpc: SolanaRpc;
  baker: TransactionSigner;
  pot: Address;
  answer: number;
  /** Lamports in a SOL pot, USDC units in a USDC one. */
  amount: bigint;
  slippageBps?: number;
  /** On a retry: the `expectedEntryTotal` saved from the first attempt. */
  expectedEntryTotal?: bigint;
  /** A guess pot's guess (F7; the grid's point, in the feed's units); the join's answer is then 0. Any other pot takes none. */
  guess?: bigint;
  /** Add the Turbo; its exact surcharge at the pot's copied rate is signed as `max_turbo_lamports`. */
  turbo?: boolean;
  /** A-8: the program deploy this client was built for; checked first when given. */
  deploySlot?: bigint | null;
}): Promise<PreparedPotJoin> {
  const slippageBps = a.slippageBps ?? 100;
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > MAX_SLIPPAGE_BPS)
    throw new RangeError(`slippageBps must be an integer from 0 to ${MAX_SLIPPAGE_BPS}`);
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const { rpc } = a;
  const [potRaw, configRaw, entryRaw] = await Promise.all([
    fetchRaw(rpc, a.pot),
    fetchRaw(rpc, await configAddress()),
    fetchRaw(rpc, await potEntryAddress(a.pot, a.baker.address, a.answer)),
  ]);
  if (!potRaw || !configRaw) throw new Error("the pot or the config does not exist");
  const pot = decodePot(potRaw);
  const cakeRaw = await fetchRaw(rpc, pot.cake);
  if (!cakeRaw) throw new Error(`the pot's Cake ${pot.cake} does not exist`);
  const entry = entryRaw && entryRaw.data.length > 0 ? decodePotEntry(entryRaw) : null;
  const chain = await readChainTime(rpc);
  const config = decodeGlobalConfig(configRaw);
  // Sprint 51: a race on Pyth prices passes each subject's sponsored price account (read as it stands), after the listed slots.
  const cakeView = viewCake(cakeRaw);
  const racers = await raceJoinAccounts(cakeView);
  const lives = await Promise.all(racers.map((at) => fetchRaw(rpc, at as Address)));
  const input = {
    slot: chain.slot,
    lives,
    expectedLives: racers,
    pot,
    potAddress: a.pot,
    cakeAddress: await potCakeAddress(a.pot),
    cake: viewCake(cakeRaw),
    config,
    entry,
    now: chain.unixTimestamp,
    epoch: chain.epoch,
    baker: a.baker.address,
    answer: a.answer,
    amount: a.amount,
    guess: a.guess,
  };
  // The floor is signed for the join as it may land a margin later (the opening's 60 s, I2): the weight only falls.
  const weighAt = chain.unixTimestamp + CAKE_LANDING_MARGIN_SECS;
  const check = checkPotJoin({ ...input, expectedEntryTotal: a.expectedEntryTotal, turbo: a.turbo ?? false, weighAt });
  if (!check.ok) return { ok: false, stage: "check", check };
  const usdc = pot.currency === Currency.Usdc ? { mint: pot.mint } : undefined;
  if (usdc) {
    const funds = await usdcFunds(rpc, a.baker.address, usdc.mint, a.amount + check.turbo);
    if (funds) return { ok: false, stage: "funds", check, funds };
  }
  const estimate = (check.estimateBps * BigInt(10_000 - slippageBps)) / 10_000n;
  const minReturnBps = Number(estimate > BigInt(U32_MAX) ? BigInt(U32_MAX) : estimate);
  const ix = await buildPotJoin({
    baker: a.baker,
    pot: a.pot,
    answer: a.answer,
    guess: a.guess,
    amount: a.amount,
    minReturnBps,
    expectedEntryTotal: check.expectedEntryTotal,
    joinIndex: check.joinIndex,
    maxTurboLamports: check.turbo,
    lockAccounts: racers as Address[],
    usdc,
  });
  const message = await messageFor(rpc, a.baker, ix);
  const transaction = compileTransaction(message);
  const context = {
    cluster: "devnet" as const,
    pots: new Map([[a.pot as string, pot]]),
    // A race's join passes its subjects' price accounts first: the summary derives them from the Cake this screen read.
    cakes: new Map([[pot.cake as string, cakeView]]),
  };
  const summary = summarizeMessage(transaction.messageBytes, { signer: a.baker.address, context });
  if (!summary.trusted) throw new PotPreparationError("join", summary.lines.join(" | "));
  const said = usdc ? summary.unitsAtMost : summary.lamportsAtMost - summary.priorityFeeAtMost;
  if (said !== a.amount + check.turbo) throw new Error("the summary's bound is not the join's: nothing was signed");
  const simulation = await simulate(rpc, message);
  if (!simulation.ok) return { ok: false, stage: "simulation", check, simulation, summary };
  const joinRent = await rentExemptMinimum(rpc, ACCOUNT_LEN_QUESTIONS.potJoin);
  const rents = joinRent + (entry ? 0n : await rentExemptMinimum(rpc, ACCOUNT_LEN_QUESTIONS.potEntry));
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
    answer: a.answer,
    answerName: potAnswerNames(input.cake)?.[a.answer] ?? null,
    guess: pot.answerCount === 0 ? guessOfMessage(transaction.messageBytes) : null,
    minReturnBps,
    message,
    transaction,
    simulation,
    summary,
    debit: { amount, turbo, rents, networkFee: fee, total: amount + turbo + rents + fee, ...units },
  };
}

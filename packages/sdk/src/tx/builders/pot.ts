/**
 * Purpose: a pot's opening and its creator's acts (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 5.1, 5.2, 7.1 and 8.2),
 *          built by the Codama client from the Shank IDL with every program address derived here: `pot_open` (55), paid
 *          at a tier or with a partner's credit; `house_pot_open` (56), free, the only path of a house demonstration;
 *          `pot_add_prize` (59); `pot_creator_cancel` (77). The pot is `["pot", question_key]`, its vault
 *          `["pot_vault", pot]`, its Cake `["pot_cake", pot]` and its marker `["question", key]`, all created by the opening.
 *          The devnet build's instructions only (read/clusters.ts).
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot's builders)
 *
 * A builder checks nothing a program rule decides (A-10): the shape of what it is given (./pot-question.ts: ten
 * subjects at most, a key of 32 bytes, no account after the listed ones that this build's program refuses), and the
 * addresses. A price subject names its feed by its index in the cluster's compiled list and passes no account
 * (section 8.2); this build's one pair reads nothing at an opening, so a USDC opening's token tail is all that follows
 * the listed slots: three accounts for a credit or a house opening, four for a paid one.
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getHousePotOpenInstruction,
  getPotAddPrizeInstruction,
  getPotCreatorCancelInstruction,
  getPotOpenInstruction,
} from "../../idl/generated/instructions";
import { Currency, Origin } from "../../idl/generated/types";
import { SOL_USD_ACCOUNT, Tier } from "../../read/constants";
import { configAddress, creditsAddress, questionAddress } from "../../read/pdas";
import { potAddress, potCakeAddress, potVaultAddress } from "../../read/pdas-questions";
import {
  countersOf,
  curvesOf,
  levelAccountOf,
  potAskShape,
  potQuestionArgs,
  raceAccountsOf,
  type PotAsk,
} from "./pot-question";
import { ataAddress, campaignTail, withAccounts, type Usdc } from "./token-tail";

const ZERO = "11111111111111111111111111111111" as Address;

/** The addresses every opening creates, from the question's key. */
async function openingSlots(questionKey: Uint8Array) {
  const pot = await potAddress(questionKey);
  const [config, potVault, cake, question] = await Promise.all([
    configAddress(),
    potVaultAddress(pot),
    potCakeAddress(pot),
    questionAddress(questionKey),
  ]);
  return { config, pot, potVault, cake, question, solUsdPrice: SOL_USD_ACCOUNT };
}

/**
 * What follows an opening's listed slots: a USDC opening's token tail, whose fourth account is the payer's own USDC
 * account only when the opening is paid (`opening.rs`: three accounts for a credit or a house opening, four for a paid
 * one); nothing in SOL. No subject is read at an opening in this build.
 */
async function openingTail(pot: Address, payer: Address | null, usdc?: Usdc) {
  if (!usdc) return [];
  return campaignTail(usdc, pot, payer === null ? [] : [await ataAddress(payer, usdc.mint)]);
}

/** What follows an opening's listed slots: a level question's live price account (read-only), then the USDC tail. */
async function openingExtras(ask: PotAsk, pot: Address, payer: Address | null, usdc?: Usdc) {
  const live = await levelAccountOf(ask);
  const first = live === null ? [] : [{ address: live, role: AccountRole.READONLY }];
  const curves = [...curvesOf(ask), ...countersOf(ask)].map((address) => ({ address, role: AccountRole.READONLY }));
  // Sprint 51: a race on absolute targets reads each subject's own price account at birth.
  const race = (await raceAccountsOf(ask)).map((address) => ({ address, role: AccountRole.READONLY }));
  return [...first, ...curves, ...race, ...(await openingTail(pot, payer, usdc))];
}

/**
 * `pot_open`: any wallet but a team key or the admin opens a pot and its Cake in one instruction, paid at a tier
 * (`credit` left out) or with one of its Levain credits (`credit: true`: `origin` Credit, nothing to pay). The credits
 * record `["credits", creator]` fills its slot on both paths; a paid opening does not read it.
 */
export async function buildPotOpen(a: {
  creator: TransactionSigner;
  ask: PotAsk;
  /** The key the program computes from the canonical content (read/pot-key.ts): the pot's and the marker's seed. */
  questionKey: Uint8Array;
  tier: Tier;
  credit?: boolean;
  /** The most the creator accepts to pay (T25): lamports, or USDC units; ignored by a credit opening. */
  maxLamports: bigint;
  /** `GlobalConfig.params_version` as read for the preview. */
  expectedParamsVersion: number;
  /** A USDC pot's mint (`GlobalConfig.usdc_mint`). */
  usdc?: Usdc;
}): Promise<Instruction> {
  potAskShape(a.ask, a.questionKey);
  const at = await openingSlots(a.questionKey);
  const currency = a.usdc ? Currency.Usdc : Currency.Sol;
  const ix = getPotOpenInstruction({
    creator: a.creator,
    ...at,
    credits: await creditsAddress(a.creator.address),
    asked: potQuestionArgs(a.ask),
    origin: a.credit ? Origin.Credit : Origin.Paid,
    tier: a.tier,
    currency,
    maxLamports: a.maxLamports,
    expectedParamsVersion: a.expectedParamsVersion,
  });
  return withAccounts(ix, await openingExtras(a.ask, at.pot, a.credit ? null : a.creator.address, a.usdc));
}

/**
 * `house_pot_open`: the house opener or a team key opens a free house pot; `operators` are a house demonstration's two
 * operator keys, stored in its Cake (section 7.9), none for any other house pot.
 */
export async function buildHousePotOpen(a: {
  opener: TransactionSigner;
  ask: PotAsk;
  questionKey: Uint8Array;
  expectedParamsVersion: number;
  operators?: readonly Address[];
  usdc?: Usdc;
}): Promise<Instruction> {
  potAskShape(a.ask, a.questionKey);
  if ((a.operators?.length ?? 0) > 2) throw new RangeError("a house demonstration names at most two operators");
  const at = await openingSlots(a.questionKey);
  const currency = a.usdc ? Currency.Usdc : Currency.Sol;
  const ix = getHousePotOpenInstruction({
    opener: a.opener,
    ...at,
    asked: potQuestionArgs(a.ask),
    currency,
    expectedParamsVersion: a.expectedParamsVersion,
    operators: [...(a.operators ?? []), ZERO, ZERO].slice(0, 2),
  });
  // A house pot pays nothing at opening: its token tail names no payer's account.
  return withAccounts(ix, await openingExtras(a.ask, at.pot, null, a.usdc));
}

/** `pot_add_prize`: `sponsor` adds US$`usd` to `pot`, charged at the sponsored SOL/USD account, or in USDC units. */
export async function buildPotAddPrize(a: {
  sponsor: TransactionSigner;
  pot: Address;
  /** Whole US$. */
  usd: bigint;
  /** The most the prize may cost: lamports at the SOL/USD price, or USDC units. */
  maxLamports: bigint;
  expectedParamsVersion: number;
  usdc?: Usdc;
}): Promise<Instruction> {
  const ix = getPotAddPrizeInstruction({
    sponsor: a.sponsor,
    config: await configAddress(),
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    solUsdPrice: SOL_USD_ACCOUNT,
    usd: a.usd,
    maxLamports: a.maxLamports,
    expectedParamsVersion: a.expectedParamsVersion,
  });
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.pot, [await ataAddress(a.sponsor.address, a.usdc.mint)]));
}

/** `pot_creator_cancel`: the pot's creator (a house pot: the house opener or a team key) cancels before any entry. */
export async function buildPotCreatorCancel(a: { canceller: TransactionSigner; pot: Address }): Promise<Instruction> {
  return getPotCreatorCancelInstruction({ canceller: a.canceller, config: await configAddress(), pot: a.pot });
}

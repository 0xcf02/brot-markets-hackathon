/**
 * Purpose: what A-3 adds for a V1 opening (V5-PROGRAM-SPEC sections 5.13 and 5.14; Sprint 29's open item 5): a USDC
 *          tier's bound (its exact units, no Pyth price, so no margin), the payer's USDC account read before anything
 *          is built (absent, frozen, of another mint or short is said apart from the program's refusals), the token
 *          vault's rent in the debit and the units apart; and the co-creator as a slot a later signature fills.
 * Version: 0.0.1
 * Sprint:  37b (the SDK in USDC, switched off)
 */
import { createNoopSigner, type Address } from "@solana/kit";

import { Currency, Tier } from "../read/constants";
import { openingParams, tierTerms, type GlobalConfig } from "../read/accounts";
import { decodeTokenAccount, fundsProblem, TOKEN_ACCOUNT_LEN, type FundsProblem } from "../read/chain/token-account";
import { isRefusal } from "../read/errors";
import { U64_MAX } from "../read/math/integers";
import { usdUnits } from "../read/math/usdc";
import { openingDebit, openingQuote, type ChainClock, type FetchedAccount, type OpeningDebit } from "../read/quote";
import { fetchRaw, rentExemptMinimum, type SolanaRpc } from "../read/rpc";
import type { CoCreator } from "./builders/opening-accounts";
import { ataAddress } from "./builders/token-tail";

/** A co-creator named at opening: its wallet and its part of the creator share, 0 to 10,000 bps. */
export type CoCreatorChoice = { address: Address; shareBps: number };

/** The co-creator's slot, signed later by its own wallet: the creator's preparation only places it. */
export const coCreatorSlot = (co?: CoCreatorChoice): CoCreator | undefined =>
  co ? { signer: createNoopSigner(co.address), shareBps: co.shareBps } : undefined;

/**
 * The bound an opening signs: a SOL tier's quote plus the margin (`null` when the price refuses, the checks then
 * running with no bound); a USDC tier's exact units, which no price moves.
 */
export function openingBound(a: {
  config: GlobalConfig;
  tier: Tier;
  currency: Currency;
  solUsd: FetchedAccount | null;
  clock: ChainClock;
  marginBps?: number;
}): { maxLamports: bigint; quoted: boolean } {
  const terms = a.tier === Tier.None ? null : tierTerms(a.config, a.tier);
  if (terms === null) return { maxLamports: a.tier === Tier.None ? 0n : U64_MAX, quoted: a.tier === Tier.None };
  if (a.currency === Currency.Usdc) return { maxLamports: usdUnits(BigInt(terms.priceUsd)), quoted: true };
  if (!a.solUsd) return { maxLamports: U64_MAX, quoted: false };
  try {
    const params = openingParams(a.config, a.tier);
    return {
      maxLamports: openingQuote({ params, solUsd: a.solUsd, clock: a.clock, marginBps: a.marginBps }).maxLamports,
      quoted: true,
    };
  } catch (error) {
    if (!isRefusal(error)) throw error;
    return { maxLamports: U64_MAX, quoted: false };
  }
}

/** A USDC payer's account that cannot pay: what it holds and what is needed, in units. */
export type FundsShort = { problem: FundsProblem; need: bigint; have: bigint; account: Address };

/** Reads `payer`'s USDC account of `mint`: `null` when it can pay `need` units, or why not. */
export async function usdcFunds(
  rpc: SolanaRpc,
  payer: Address,
  mint: Address,
  need: bigint,
): Promise<FundsShort | null> {
  const account = await ataAddress(payer, mint);
  const token = decodeTokenAccount(await fetchRaw(rpc, account));
  const problem = fundsProblem(token, mint, need);
  return problem === null ? null : { problem, need, have: token?.amount ?? 0n, account };
}

/** A USDC opening's units, apart from the SOL debit, whose payment is then 0 and whose vault rent counts the token vault. */
export type UsdcDebit = { mint: Address; units: bigint; maxUnits: bigint; tokenVaultRent: bigint };

/** The debit of an opening in either currency: `total` and `maxTotal` are always lamports. */
export async function openingDebitOf(a: {
  rpc: SolanaRpc;
  currency: Currency;
  mint: Address;
  paid: bigint;
  maxPayment: bigint;
  networkFee: bigint;
  rents: { campaign: bigint; vault: bigint; question: bigint };
}): Promise<OpeningDebit & { usdc?: UsdcDebit }> {
  const base = { campaignRent: a.rents.campaign, questionRent: a.rents.question, networkFee: a.networkFee };
  if (a.currency !== Currency.Usdc) {
    return openingDebit({ ...base, payment: a.paid, maxPayment: a.maxPayment, vaultRent: a.rents.vault });
  }
  const tokenVaultRent = await rentExemptMinimum(a.rpc, TOKEN_ACCOUNT_LEN);
  const debit = openingDebit({ ...base, payment: 0n, maxPayment: 0n, vaultRent: a.rents.vault + tokenVaultRent });
  return { ...debit, usdc: { mint: a.mint, units: a.paid, maxUnits: a.maxPayment, tokenVaultRent } };
}

/**
 * Purpose: what an added prize costs (Sprint 26; V5-PROGRAM-SPEC 1.0.5 section 5.5). Mirrors the charge of
 *          programs/brot-markets/src/instructions/prizes/sponsor_add_prize.rs: the SOL/USD account read and checked as a
 *          paid opening's (row 7's codes, ./quote.ts), `usd` charged exactly at `price − conf`, the creator's own prize
 *          at least the campaign's minimum entry (`SponsorAmountOutOfRange`), at most the signed `maxLamports`
 *          (`SponsorAboveMaxLamports`), split at the campaign's `sponsor_prize_bps` into the pot part and Brot's part.
 *          A USDC campaign's prize (2026-11-11, the program's `prize_charge`): `usd × 10^6` units, no price read, its
 *          bound the charge itself; every amount is then units.
 * Version: 0.1.0 (USDC; 0.0.1, Sprint 26)
 * Sprint:  26 (sponsorship by added prizes); USDC on devnet
 *
 * The whole charge moves into the campaign's vault: the pot part joins R in a Split, Brot's part is held until close
 * (spec 1.0.5). The `PrizeSponsor`'s rent comes on top, back to the sponsor at settlement.
 */
import { Currency } from "./constants";
import { refuse } from "./errors";
import { U64_MAX } from "./math/integers";
import { openingPaidLamports } from "./math/opening";
import { usdUnits } from "./math/usdc";
import { splitPrize, type PrizeParts } from "./math/prize";
import { readSolUsdPrice, withMargin, type ChainClock, type FetchedAccount, type PriceRules } from "./quote";

/** A prize's charge: `paid` (at most `maxLamports`), its two parts, and the SOL/USD price it was charged at. */
export type PrizeCharge = PrizeParts & { paid: bigint; price: bigint; exponent: number; publishTime: bigint };

/** What the program charges a prize of `usd`, or its refusal, in its order after the amount rules. */
export function chargeSponsorPrize(a: {
  rules: PriceRules;
  usd: bigint;
  sponsorPrizeBps: number;
  maxLamports: bigint;
  solUsd: FetchedAccount;
  clock: ChainClock;
  /** The campaign's `min_entry_lamports` for the creator's own prize; `null` for a third party's. */
  creatorMinLamports: bigint | null;
  /** The campaign's currency (2026-11-11): a USDC campaign's prize is `usd × 10^6` units, no price read (`prize_charge`).
   * Required, so a caller can never quote a USDC campaign in lamports by leaving it out (the reviews). */
  currency: Currency;
}): PrizeCharge {
  const price =
    a.currency === Currency.Usdc
      ? { price: 0n, exponent: 0, publishTime: 0n }
      : readSolUsdPrice(a.solUsd, a.clock, a.rules);
  const paid = a.currency === Currency.Usdc ? usdUnits(a.usd) : openingPaidLamports(a.usd, price.price, price.exponent);
  if (a.creatorMinLamports !== null && paid < a.creatorMinLamports) refuse("SponsorAmountOutOfRange");
  if (paid > a.maxLamports) refuse("SponsorAboveMaxLamports");
  const parts = splitPrize(paid, a.sponsorPrizeBps);
  return { ...parts, paid, price: price.price, exponent: price.exponent, publishTime: price.publishTime };
}

/** The preview of a prize: the charge now, its split, and the `maxLamports` to sign, `marginBps` above it. */
export type SponsorPrizeQuote = PrizeCharge & { usd: bigint; maxLamports: bigint; marginBps: number };

/**
 * The quote a sponsor previews: the charge at the current SOL/USD account and `maxLamports` that charge plus
 * `marginBps` (100 by default, 1%), rounded up, as an opening's quote, so the price may move that much before the
 * program refuses with `SponsorAboveMaxLamports` instead of charging more.
 */
export function sponsorPrizeQuote(a: {
  rules: PriceRules;
  usd: bigint;
  sponsorPrizeBps: number;
  solUsd: FetchedAccount;
  clock: ChainClock;
  creatorMinLamports?: bigint | null;
  marginBps?: number;
  currency: Currency;
}): SponsorPrizeQuote {
  const charge = chargeSponsorPrize({ ...a, maxLamports: U64_MAX, creatorMinLamports: a.creatorMinLamports ?? null });
  // In USDC the charge is exact (no price moves it): the bound signed is the charge itself, no margin.
  if (a.currency === Currency.Usdc) return { ...charge, usd: a.usd, maxLamports: charge.paid, marginBps: 0 };
  const marginBps = a.marginBps ?? 100;
  return { ...charge, usd: a.usd, maxLamports: withMargin(charge.paid, marginBps), marginBps };
}

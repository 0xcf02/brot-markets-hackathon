/**
 * Purpose: what an opening pays and the minimum entry it stores (row 7 of TP 3.4.10; V5-PROGRAM-SPEC sections 5.1 and
 *          5.11): the sponsored Pyth SOL/USD price, read at every opening and charged at `price − conf`; a tier's exact
 *          price at it, split by the tier's prize share, at most the `max_lamports` the creator signs (T25); nothing
 *          for a team key's free opening; US$`min_entry_usd` in lamports; and the preview of the whole debit, where the
 *          three rents and the network fee come on top of what moves into the vault. Mirrors
 *          programs/brot-markets/src/instructions/campaigns/open_campaign/payment.rs.
 * Version: 0.2.0 (Sprint 24: the tier's exact price; the price read at every opening; the minimum entry; the marker's rent)
 * Sprint:  05 (SDK); 24
 *
 * `chargeOpening` returns what the program would charge, or throws its refusal, in its order. `openingQuote` is the
 * preview: the same charge with `max_lamports` set a margin above it, so a price that moves between preview and
 * signature cannot charge more than the creator saw plus the margin.
 */
import { refuse, isRefusal, type BrotErrorName } from "./errors";
import { SOL_USD_ACCOUNT, SOL_USD_FEED_HEX } from "./constants";
import { I64_MAX, I64_MIN, U64_MAX, toU64 } from "./math/integers";
import { openingPaidLamports, splitOpening } from "./math/opening";
import { checkFreshAndTight, postedWithin, type PriceRefusal } from "./chain/price-rules";
import { readPriceUpdate, SOL_USD_READ_ERRORS, type PriceReading } from "./chain/price-update";

/** An account as fetched: its address, owner and bytes. */
export type FetchedAccount = { readonly address: string; readonly owner: string; readonly data: Uint8Array };
/** The cluster's clock: Unix time and slot, from the Clock sysvar, never the device (A-7). */
export type ChainClock = { readonly unixTimestamp: bigint; readonly slot: bigint; readonly epoch?: bigint };
/**
 * What row 7 charges with: the US$ and the prize share (`openingParams`: a tier's exact price and split;
 * `sealedParams`: a sealed entry's floor and split), and the price rules.
 */
export type OpeningParams = {
  readonly openingFeeUsd: bigint;
  readonly openingPrizeBps: number;
  readonly maxPriceAge: number;
  readonly maxPriceConfBps: number;
};
/** The price rules of the SOL/USD read (`max_price_age`, `max_price_conf_bps`). */
export type PriceRules = Pick<OpeningParams, "maxPriceAge" | "maxPriceConfBps">;

/** The SOL/USD price an opening reads (`SolUsd`): its charged low end, `price − conf`, exponent and publish time. */
export type SolUsdPrice = { price: bigint; exponent: number; publishTime: bigint };

/** What an opening moves into the vault and the price it was charged at (`Payment`); zero for a free one. */
export type Payment = {
  paid: bigint;
  prize: bigint;
  fee: bigint;
  price: bigint;
  exponent: number;
  publishTime: bigint;
};

const FREE: Payment = { paid: 0n, prize: 0n, fee: 0n, price: 0n, exponent: 0, publishTime: 0n };
const ROW7_FRESHNESS: Record<PriceRefusal, BrotErrorName> = {
  Stale: "SolUsdStale",
  NonPositive: "SolUsdPriceNonPositive",
  ConfidenceTooWide: "SolUsdConfidenceTooWide",
};

/** The price a paid opening is charged at, the low end of the band (`charged_price`). */
export function chargedPrice(reading: PriceReading): bigint {
  if (reading.conf > I64_MAX) refuse("MathOverflow");
  const low = reading.price - reading.conf;
  if (low < I64_MIN) refuse("MathOverflow");
  if (low <= 0n) refuse("SolUsdPriceNonPositive");
  return low;
}

/** The SOL/USD account read and checked with row 7's own errors, the slot bound included. */
export function readSolUsd(account: FetchedAccount, clock: ChainClock, rules: PriceRules): PriceReading {
  if (account.address !== SOL_USD_ACCOUNT) refuse("SolUsdAccountMismatch");
  let reading: PriceReading;
  try {
    reading = readPriceUpdate(account.owner, account.data, SOL_USD_FEED_HEX);
  } catch (error) {
    const renamed = isRefusal(error) ? SOL_USD_READ_ERRORS[error.errorName] : undefined;
    if (renamed) refuse(renamed);
    throw error;
  }
  const refusal = checkFreshAndTight(reading, clock.unixTimestamp, rules.maxPriceAge, rules.maxPriceConfBps);
  if (refusal) refuse(ROW7_FRESHNESS[refusal]);
  if (!postedWithin(reading, clock.slot, rules.maxPriceAge)) refuse("SolUsdStale");
  return reading;
}

/** `read_price`: the SOL/USD account read, checked and charged at `price − conf`. */
export function readSolUsdPrice(account: FetchedAccount, clock: ChainClock, rules: PriceRules): SolUsdPrice {
  const reading = readSolUsd(account, clock, rules);
  return { price: chargedPrice(reading), exponent: reading.exponent, publishTime: reading.publishTime };
}

/**
 * `charge`: `usd` exactly at `price`, at most `maxLamports` (`OpeningAboveMaxLamports`), split by `prizeBps`; nothing
 * for a free opening (`terms` null), whatever `maxLamports`.
 */
export function chargeAt(
  terms: { usd: bigint; prizeBps: number } | null,
  price: SolUsdPrice,
  maxLamports: bigint,
): Payment {
  if (terms === null) return FREE;
  const paid = openingPaidLamports(terms.usd, price.price, price.exponent);
  if (paid > maxLamports) refuse("OpeningAboveMaxLamports");
  const split = splitOpening(paid, terms.prizeBps);
  return { ...split, price: price.price, exponent: price.exponent, publishTime: price.publishTime };
}

/** Section 5.11: the smallest entry, `ceil(min_entry_usd × 10^(9−e) / (p − conf))` lamports (`min_entry_lamports`). */
export const minEntryLamports = (minEntryUsd: bigint, price: SolUsdPrice): bigint =>
  openingPaidLamports(minEntryUsd, price.price, price.exponent);

/**
 * Row 7 (`payment::read_price` then `payment::charge`): the SOL/USD price is read at every opening, a free one
 * included; then a paid tier's exact price (`params.openingFeeUsd`) is charged, or nothing when `free`.
 */
export function chargeOpening(a: {
  params: OpeningParams;
  free: boolean;
  maxLamports: bigint;
  solUsd: FetchedAccount;
  clock: ChainClock;
}): Payment {
  const price = readSolUsdPrice(a.solUsd, a.clock, a.params);
  const terms = a.free ? null : { usd: a.params.openingFeeUsd, prizeBps: a.params.openingPrizeBps };
  return chargeAt(terms, price, a.maxLamports);
}

/** `paid` plus `marginBps` of it, rounded up: the `max_lamports` a preview signs. */
export function withMargin(paid: bigint, marginBps = 100): bigint {
  if (!Number.isInteger(marginBps) || marginBps < 0 || marginBps > 10_000) throw new RangeError("marginBps");
  return toU64(paid + (paid * BigInt(marginBps) + 9_999n) / 10_000n);
}

/** The preview of a paid opening: the charge now, and the `max_lamports` to sign. */
export type OpeningQuote = Payment & { openingUsd: bigint; maxLamports: bigint; marginBps: number };

/**
 * The quote a creator previews for a tier (`openingParams(config, tier)`): the charge at the current SOL/USD account,
 * and `maxLamports` that charge plus `marginBps` (100 by default, 1%), rounded up, so the price may move that much
 * before the program refuses with `OpeningAboveMaxLamports` instead of charging more.
 */
export function openingQuote(a: {
  params: OpeningParams;
  solUsd: FetchedAccount;
  clock: ChainClock;
  marginBps?: number;
}): OpeningQuote {
  const marginBps = a.marginBps ?? 100;
  const payment = chargeOpening({ ...a, free: false, maxLamports: U64_MAX });
  const maxLamports = withMargin(payment.paid, marginBps);
  return { ...payment, openingUsd: a.params.openingFeeUsd, maxLamports, marginBps };
}

/** The whole debit of an opening, as the creator's wallet will see it (Sprint 02 review; the marker, Sprint 24). */
export type OpeningDebit = {
  /** What moves into the vault now, and the most it may be (`max_lamports`). */
  payment: bigint;
  maxPayment: bigint;
  /** The rents of the `Campaign`, its vault and its `QuestionMarker`, returned to the creator at close. */
  campaignRent: bigint;
  vaultRent: bigint;
  questionRent: bigint;
  networkFee: bigint;
  /** Everything that leaves the wallet now, and at most. */
  total: bigint;
  maxTotal: bigint;
};

/** The debit preview: `max_lamports` covers only the payment; the rents and the network fee come on top. */
export function openingDebit(a: {
  payment: bigint;
  maxPayment: bigint;
  campaignRent: bigint;
  vaultRent: bigint;
  questionRent: bigint;
  networkFee: bigint;
}): OpeningDebit {
  const extra = a.campaignRent + a.vaultRent + a.questionRent + a.networkFee;
  return { ...a, total: a.payment + extra, maxTotal: a.maxPayment + extra };
}

/**
 * Purpose: what a sealed entry costs (Sprint 15, founder answer of 2026-10-13). Mirrors
 *          programs/brot-markets/src/instructions/entries/sealed_charge.rs: at least the config's `sealed_floor_usd`,
 *          never zero (`SealedEntryBelowFloor`), then row 7's price read and charge (./quote.ts) for exactly the
 *          entry's US$, at most the signed `maxLamports`, split by `sealed_prize_bps` (`sealedParams` in
 *          ./accounts.ts): the entry part joins the pot, the fee part is held in the sponsor's `SealedFee`.
 * Version: 0.2.0 (Sprint 24: the floor checked here, since row 7 charges an opening's exact tier price; 0.1.1, Sprint 23)
 * Sprint:  15 (lane L15); 23; 24
 *
 * Row 7's `OpeningAboveMaxLamports` becomes `SealedEntryAboveMaxLamports`; a refusal of the SOL/USD account keeps its
 * row 7 code. No tier is read (V5-PROGRAM-SPEC section 5.16, [REC]).
 */
import { isRefusal, refuse } from "./errors";
import { U64_MAX } from "./math/integers";
import {
  chargeAt,
  readSolUsdPrice,
  withMargin,
  type ChainClock,
  type FetchedAccount,
  type OpeningParams,
  type Payment,
} from "./quote";

/** Runs row 7's `charge`, with its bound renamed as the sealed entry names it. */
function sealed<T>(charge: () => T): T {
  try {
    return charge();
  } catch (error) {
    if (isRefusal(error) && error.errorName === "OpeningAboveMaxLamports") refuse("SealedEntryAboveMaxLamports");
    throw error;
  }
}

/** A sealed entry's charge: `paid` (at most `maxLamports`), of which `entry` joins the pot and `fee` is held. */
export type SealedCharge = Payment & { entry: bigint };

/** What the program charges a sealed entry of `entryUsd`, or its refusal, in its order (`sealed_charge`). */
export function chargeSealedEntry(a: {
  params: OpeningParams;
  entryUsd: bigint;
  maxLamports: bigint;
  solUsd: FetchedAccount;
  clock: ChainClock;
}): SealedCharge {
  if (a.entryUsd === 0n || a.entryUsd < a.params.openingFeeUsd) refuse("SealedEntryBelowFloor");
  const price = readSolUsdPrice(a.solUsd, a.clock, a.params);
  const terms = { usd: a.entryUsd, prizeBps: a.params.openingPrizeBps };
  const payment = sealed(() => chargeAt(terms, price, a.maxLamports));
  return { ...payment, entry: payment.prize };
}

/** The preview of a sealed entry: the charge now, its split, and the `maxLamports` to sign, `marginBps` above it. */
export type SealedEntryQuote = SealedCharge & { entryUsd: bigint; maxLamports: bigint; marginBps: number };

/**
 * The quote a sponsor previews: the charge at the current SOL/USD account and `maxLamports` that charge plus
 * `marginBps` (100 by default, 1%), rounded up, as an opening's quote (`openingQuote`), so the price may move that
 * much before the program refuses with `SealedEntryAboveMaxLamports` instead of charging more.
 */
export function sealedEntryQuote(a: {
  params: OpeningParams;
  entryUsd: bigint;
  solUsd: FetchedAccount;
  clock: ChainClock;
  marginBps?: number;
}): SealedEntryQuote {
  const marginBps = a.marginBps ?? 100;
  const charge = chargeSealedEntry({ ...a, maxLamports: U64_MAX });
  return { ...charge, entryUsd: a.entryUsd, maxLamports: withMargin(charge.paid, marginBps), marginBps };
}

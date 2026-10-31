/**
 * Purpose: what a V1 opening adds to `validateOpenCampaign` (V5-PROGRAM-SPEC sections 5.13 and 5.14), the mirror of
 *          programs/brot-markets/src/instructions/campaigns/open_campaign/v1_opening.rs and usdc_payment.rs: the
 *          currency byte; a co-creator's rules (the CO_CREATOR switch, the split from 0 to 10,000 bps with one named
 *          and 0 without, neither the creator nor a team key nor the admin, signing in its slot); a USDC opening's
 *          switch and mint; and a USDC tier's charge, `price_usd × 10^6` units at most the signed bound, split by the
 *          tier's prize share as SOL is, with the minimum entry `min_entry_usd × 10^6`. No Pyth price is read for USDC.
 * Version: 0.0.1
 * Sprint:  37b (the SDK in USDC, switched off)
 */
import { refuse } from "../errors";
import { Currency, FEATURES, SYSTEM_PROGRAM_ID } from "../constants";
import { isTeamKey, type GlobalConfig } from "../accounts";
import { CO_CREATOR_SHARE_BPS } from "../constants-v1";
import { splitOpening } from "../math/opening";
import { usdUnits } from "../math/usdc";
import type { Payment } from "../quote";

/** The arguments V1 adds to an opening; left out, a SOL opening with no co-creator. */
export type OpenArgsV1 = {
  /** `Currency`: 0 SOL, 1 USDC; any other byte is `CurrencyUnknown`, as the program's `Currency::from_arg`. */
  currency?: number;
  /** The co-creator's wallet; the all-zero key (System Program's address) or left out: none. */
  coCreator?: string;
  coCreatorShareBps?: number;
};

/** The currency byte (`Currency::from_arg`). */
export function openingCurrency(byte: number | undefined): Currency {
  const currency = byte ?? Currency.Sol;
  if (currency !== Currency.Sol && currency !== Currency.Usdc) refuse("CurrencyUnknown");
  return currency as Currency;
}

/**
 * `v1_rules`, after the terms' version and before the schedule, in the program's order. `coCreatorSigns` is whether
 * the co-creator's slot will carry its signature (`CoCreatorNotSigner` otherwise); the SDK's builders always place it.
 */
export function checkV1Opening(
  config: GlobalConfig,
  signer: string,
  args: OpenArgsV1,
  currency: Currency,
  coCreatorSigns = true,
): void {
  const features = config.switches.featuresEnabled;
  const co = args.coCreator ?? SYSTEM_PROGRAM_ID;
  const bps = args.coCreatorShareBps ?? 0;
  const named = co !== SYSTEM_PROGRAM_ID;
  if (named || bps !== 0) {
    if ((features & FEATURES.coCreator) === 0) refuse("FeatureDisabled");
    const inRange = Number.isInteger(bps) && bps >= CO_CREATOR_SHARE_BPS.min && bps <= CO_CREATOR_SHARE_BPS.max;
    if (named ? !inRange : bps !== 0) refuse("CoCreatorSplitOutOfRange");
    if (co === signer || isTeamKey(config, co) || co === config.admin) refuse("CoCreatorNotAllowed");
    if (!coCreatorSigns) refuse("CoCreatorNotSigner");
  }
  if (currency === Currency.Usdc) {
    if ((features & FEATURES.usdc) === 0) refuse("FeatureDisabled");
    if (config.usdcMint === SYSTEM_PROGRAM_ID) refuse("UsdcNotSet");
  }
}

/** A USDC tier's charge (`usdc_payment::charge_units`): its exact units, at most `maxUnits`, split as in SOL. */
export function chargeUnits(terms: { usd: bigint; prizeBps: number }, maxUnits: bigint): Payment {
  const paid = usdUnits(terms.usd);
  if (paid > maxUnits) refuse("OpeningAboveMaxLamports");
  return { ...splitOpening(paid, terms.prizeBps), price: 0n, exponent: 0, publishTime: 0n };
}

/** A USDC campaign's minimum entry in units (`effects.rs`). */
export const minEntryUnits = (minEntryUsd: bigint): bigint => usdUnits(minEntryUsd);

/**
 * Purpose: the V1 switches as the site reads them (Sprint 37b; V5-PROGRAM-SPEC section 6.1), from the config's
 *          `features_enabled` as check-v5.ts reads CREDITS: USDC (bit 8) and CO_CREATORS (bit 9). While a switch is off,
 *          every screen and entry point of its feature is hidden; the program refuses it anyway (`FeatureDisabled`).
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC and the co-creator opening, switched off)
 */
import { Currency, FEATURES, type Campaign, type GlobalConfig } from "@brot/sdk/read";

const on = (config: GlobalConfig | null | undefined, bit: number) =>
  config !== null && config !== undefined && (config.switches.featuresEnabled & bit) !== 0;

/** The USDC switch: a USDC opening, and a USDC campaign's entry, are offered only while it is on. */
export const usdcOn = (config: GlobalConfig | null | undefined): boolean => on(config, FEATURES.usdc);

/** The CO_CREATORS switch: the co-creator opening (path B) is offered only while it is on. */
export const coCreatorsOn = (config: GlobalConfig | null | undefined): boolean => on(config, FEATURES.coCreator);

/** A campaign's money is USDC. */
export const isUsdc = (campaign: Pick<Campaign, "currency">): boolean => campaign.currency === Currency.Usdc;

/**
 * Whether the site offers an entry into `campaign`: a SOL campaign always (its own rules aside), a USDC one only while
 * the USDC switch is on. A USDC campaign's page still shows its pot and payouts in USDC with the switch off.
 */
export const entryOffered = (campaign: Pick<Campaign, "currency">, config: GlobalConfig | null | undefined) =>
  !isUsdc(campaign) || usdcOn(config);

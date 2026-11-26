/**
 * Purpose: the first two things a pot's opening checks (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 5.1, 7.1 and 7.9; programs/brot-markets/src/
 *          instructions/pots/{pot_open,house_pot_open,opening_parts,opening_rules}.rs), split from ./pot-open.ts in Sprint 51's fix round:
 *          each handler's rules on the signer and the config, in its order (`checkHandler`, which returns the formats section the opening
 *          reads), and what the opening pays and its minimum entry (`charge`: the SOL/USD price is read for a SOL pot on every path).
 * Version: 0.1.0
 * Sprint:  49 (lane qw); 51
 */
import { OperatingLevel } from "../../idl/generated/types";
import { isTeamKey, tierTerms, type GlobalConfig, type OpeningCredits } from "../accounts";
import { Currency, FEATURES, SOL_USD_ACCOUNT, SYSTEM_PROGRAM_ID, Tier } from "../constants";
import { refuse } from "../errors";
import { storedFormats } from "../formats";
import { chargeAt, minEntryLamports, readSolUsdPrice, type Payment } from "../quote";
import { absent } from "./open-accounts";
import { requireTierOffered } from "./open-rules";
import { chargeUnits, minEntryUnits } from "./open-v1";
import type { PotOpenCheckInput } from "./pot-open";

const FREE: Payment = { paid: 0n, prize: 0n, fee: 0n, price: 0n, exponent: 0, publishTime: 0n };
const creditsLeft = (c: OpeningCredits, tier: Tier) =>
  tier === Tier.Loaf ? c.loaf : tier === Tier.Batch ? c.batch : c.bakery;
/** Each handler's rules on the signer and the config, in its order; returns the formats section the opening reads. */
export function checkHandler(i: PotOpenCheckInput, config: GlobalConfig, currency: Currency, tier: Tier) {
  const features = config.switches.featuresEnabled;
  const house = i.path === "house";
  if (house) {
    const named = config.roles.houseOpener === i.signer;
    if (!named && !isTeamKey(config, i.signer)) refuse("NotHouseOpener");
    if (!named && !config.team.slice(0, config.teamLen).some((k) => k !== i.signer)) refuse("NotHouseOpener");
  } else if (isTeamKey(config, i.signer)) refuse("TeamKeyOpensHouse");
  if (i.signer === config.admin) refuse("AdminOpensNoCampaign");
  if (house && (features & FEATURES.house) === 0) refuse("FeatureDisabled");
  if (i.path === "credit" && (features & FEATURES.credits) === 0) refuse("FeatureDisabled");
  if (config.operatingLevel === OperatingLevel.EntriesHalted) refuse("OpenWhilePaused");
  const formats = storedFormats(config) ?? refuse("FormatsSectionUnset");
  const format = i.ask.format;
  if (format >= 32 || ((formats.formatsEnabled >>> format) & 1) === 0) refuse("FormatNotOpen");
  if (!house) {
    requireTierOffered(tier, config.tiers.count);
    if (tierTerms(config, tier) === null) refuse("TierUnknown");
    if (i.path === "credit") {
      if (i.credits === null) refuse("NoCredit");
      if (i.chain.unixTimestamp > i.credits.expiresAt) refuse("CreditsExpired");
      if (creditsLeft(i.credits, tier) === 0) refuse("NoCredit");
    }
  }
  if (i.expectedParamsVersion !== config.paramsVersion) refuse("CreationParamsChanged");
  if (currency === Currency.Usdc) {
    if ((features & FEATURES.usdc) === 0) refuse("FeatureDisabled");
    if (config.usdcMint === SYSTEM_PROGRAM_ID) refuse("UsdcNotSet");
  }
  return formats;
}

/** `charge`: what the opening pays and its minimum entry; the SOL/USD price is read for a SOL pot on every path. */
export function charge(i: PotOpenCheckInput, config: GlobalConfig, currency: Currency, tier: Tier) {
  const terms = i.path === "paid" ? tierTerms(config, tier) : null;
  const charged = terms ? { usd: BigInt(terms.priceUsd), prizeBps: terms.prizeBps } : null;
  const minUsd = BigInt(config.params.minEntryUsd);
  if (currency === Currency.Usdc) {
    return { payment: charged ? chargeUnits(charged, i.maxLamports) : FREE, minEntry: minEntryUnits(minUsd) };
  }
  const price = readSolUsdPrice(i.solUsd ?? absent(SOL_USD_ACCOUNT), i.readPriceAt ?? i.chain, config.params);
  return { payment: chargeAt(charged, price, i.maxLamports), minEntry: minEntryLamports(minUsd, price) };
}

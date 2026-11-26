/**
 * Purpose: `validatePotOpen`, the SDK's mirror of `pot_open` (55) and `house_pot_open` (56) for the preview
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 4.2, 5.1, 7.1, 7.9 and 8.2; programs/brot-markets/src/instructions/
 *          pots/{pot_open,house_pot_open,opening,opening_parts,opening_rules}.rs): from the question, the config, the
 *          chain's clock and the accounts the opening reads, the first refusal the program would return, in its order,
 *          or what the opening will store and charge. The program decides (A-10).
 * Version: 0.3.0 (Sprint 51: the four new formats' shape and births, ./pot-shape-new.ts and ./pot-birth-new.ts; 0.2.0, Sprint 50: F5's level and Clock births, ./pot-level.ts; 0.1.0)
 * Sprint:  49 (lane qw: the pot in the SDK); 50; 51
 *
 * Order, `pot_open`: the tier and currency bytes; no team key, not the admin; a credit's switch; the pause; the formats
 * section set and the format switched on; a paid tier the table offers, with terms (a credit's too); the credit's
 * record; the terms the opener saw; a USDC pot's switch and mint. `house_pot_open`: the house opener (or a team key
 * with another left to judge), not the admin, the HOUSE switch, the pause, the section and the format, the terms, the
 * USDC switch. Then `opening.rs`: the shape; a wallet's source public; the charge (the SOL/USD price read for SOL,
 * none for USDC) and the minimum entry; the Cake slot (a Cake there is a duplicate question); the content and the
 * schedule; each price at birth (listed, recordable on devnet, its market open at both moments) and the canonical
 * order; the pot and its vault creatable; the marker (a duplicate question).
 */
import { getAddressEncoder } from "@solana/kit";

import { Format, OperatingLevel, SubjectSource } from "../../idl/generated/types";
import { isTeamKey, tierTerms, type GlobalConfig, type OpeningCredits } from "../accounts";
import { bytesToHex } from "../bytes";
import { clusterFromName } from "../clusters";
import { Currency, FEATURES, PROGRAM_ID, SOL_USD_ACCOUNT, SYSTEM_PROGRAM_ID, Tier } from "../constants";
import { isRefusal, refuse, type BrotRefusal } from "../errors";
import { storedFormats } from "../formats";
import { checkDuration, entriesCloseAt, reviewWindowSecs } from "../math/schedule";
import { questionAddress } from "../pdas";
import { potAddress } from "../pdas-questions";
import type { PotAsk } from "../pot-ask";
import { potContentHash, potExpandedContent, potQuestionKey, potStoredSubjects } from "../pot-key";
import { chargeAt, minEntryLamports, readSolUsdPrice, type FetchedAccount, type Payment } from "../quote";
import type { ChainTime } from "../rpc";
import { checkOrder, projectedStart, type EpochPace } from "./cake-create";
import { checkClockBirth, checkLevelBirth, checkPriceSubjects } from "./pot-level";
import { absent, requireCreatable, requireNewQuestion, type AccountShape } from "./open-accounts";
import { openingTier, requireTierOffered } from "./open-rules";
import { chargeUnits, minEntryUnits, openingCurrency } from "./open-v1";
import { isAbsoluteRace, checkRaceBirth, checkWhenBirth } from "./pot-birth-new";
import { checkPotFields, checkPotShape } from "./pot-shape";
import { isNewPotFormat } from "./pot-shape-new";
import { checkCurvesBirth, checkPotShapeStamps, isStampsAsk, potStampHouseDemo } from "./pot-shape-stamps";

/** Which instruction opens: `pot_open` paid or with a credit, or the house's `house_pot_open`. */
export type PotOpenPath = "paid" | "credit" | "house";

export type PotOpenCheckInput = {
  signer: string;
  path: PotOpenPath;
  ask: PotAsk;
  /** The tier byte (`pot_open` only; the house's is ignored). */
  tier: number;
  /** The currency byte: 0 SOL, 1 USDC. */
  currency: number;
  /** The most the signer accepts to pay (a paid opening only). */
  maxLamports: bigint;
  expectedParamsVersion: number;
  config: GlobalConfig | null;
  chain: ChainTime;
  /** The build's cluster name (`clusterFromName`); devnet's when absent. */
  cluster?: string;
  solUsd: FetchedAccount | null;
  /** The chain time the SOL/USD account is read at, `chain` when left out (the landing check reads it as it was). */
  readPriceAt?: ChainTime;
  /** The signer's `["credits", signer]` record, `null` when the program owns none there (a credit opening only). */
  credits: OpeningCredits | null;
  /**
   * F5 on a price (a level format): the feed's own sponsored price account, the live account the opening passes after the
   * listed slots (`opening_level.rs`); `null` when it was not passed, which the program refuses for that pair.
   */
  live?: FetchedAccount | null;
  /**
   * A race on absolute targets (Sprint 51): each subject's sponsored price account, the live accounts the opening passes after
   * the listed slots, in subject order (`opening_new::levels`); a missing one is refused as the program refuses a wrong one.
   */
  lives?: readonly (FetchedAccount | null)[];
  /** F5 on the Clock, and F9: the Clock sysvar's epoch start and the EpochSchedule, the pace `projected_start` reads. */
  pace?: EpochPace | null;
  /** F4 on DBC stamps (question 68): each subject's curve, the `VirtualPool` the opening passes first after the listed slots, in subject order. */
  curves?: readonly (FetchedAccount | null)[];
  /** A house demonstration's operator keys (`house_pot_open`'s `operators`): a stamp question names one. */
  operators?: readonly string[];
  /** The four accounts the opening creates, as they stand now. */
  accounts: { pot: AccountShape; vault: AccountShape; cake: AccountShape; question: AccountShape };
};

export type PotOpenCheck =
  | {
      ok: true;
      tier: Tier;
      currency: Currency;
      entriesCloseAt: bigint;
      reviewWindowSecs: number;
      minEntryLamports: bigint;
      payment: Payment;
      /** The pot's question key, its address, and its marker's. */
      questionKey: Uint8Array;
      pot: string;
      question: string;
    }
  | { ok: false; refusal: BrotRefusal };

const FREE: Payment = { paid: 0n, prize: 0n, fee: 0n, price: 0n, exponent: 0, publishTime: 0n };
const creditsLeft = (c: OpeningCredits, tier: Tier) =>
  tier === Tier.Loaf ? c.loaf : tier === Tier.Batch ? c.batch : c.bakery;
const keyBytes = (a: string) => Uint8Array.from(getAddressEncoder().encode(a as never));

/** Each handler's rules on the signer and the config, in its order; returns the formats section the opening reads. */
function checkHandler(i: PotOpenCheckInput, config: GlobalConfig, currency: Currency, tier: Tier) {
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
function charge(i: PotOpenCheckInput, config: GlobalConfig, currency: Currency, tier: Tier) {
  const terms = i.path === "paid" ? tierTerms(config, tier) : null;
  const charged = terms ? { usd: BigInt(terms.priceUsd), prizeBps: terms.prizeBps } : null;
  const minUsd = BigInt(config.params.minEntryUsd);
  if (currency === Currency.Usdc) {
    return { payment: charged ? chargeUnits(charged, i.maxLamports) : FREE, minEntry: minEntryUnits(minUsd) };
  }
  const price = readSolUsdPrice(i.solUsd ?? absent(SOL_USD_ACCOUNT), i.readPriceAt ?? i.chain, config.params);
  return { payment: chargeAt(charged, price, i.maxLamports), minEntry: minEntryLamports(minUsd, price) };
}

async function check(i: PotOpenCheckInput): Promise<Extract<PotOpenCheck, { ok: true }>> {
  const cluster = clusterFromName(i.cluster);
  const tier = i.path === "house" ? Tier.None : openingTier(i.tier);
  const currency = openingCurrency(i.currency);
  if (i.config === null) return refuse("WrongOwner");
  const { config, chain, ask } = i;
  const formats = checkHandler(i, config, currency, tier);
  // A question on DBC curves has its own shape (`shape_stamps.rs`) and opens only as a house demonstration with an operator.
  const stamps = isStampsAsk(ask);
  // Sprint 51: the four new formats check their own shape, on stamps too (`opening_new::check_shape`).
  const source =
    stamps && !isNewPotFormat(ask.format) ? checkPotShapeStamps(ask, formats) : checkPotShape(ask, formats);
  if (stamps) potStampHouseDemo(i.path, i.operators);
  if (i.path !== "house" && ((formats.publicSources >>> source) & 1) === 0) refuse("SourceNotPublic");
  const { payment, minEntry } = charge(i, config, currency, tier);
  if (i.accounts.cake !== null && i.accounts.cake.owner === PROGRAM_ID) refuse("DuplicateQuestion");
  requireCreatable(i.accounts.cake);
  const content = potExpandedContent(ask, currency, chain.unixTimestamp);
  checkPotFields(ask.format, content);
  const [opens, deadline, now] = [BigInt(content.opensAt), ask.deadlineAt, chain.unixTimestamp];
  checkDuration(now, deadline, config.schedule);
  const close = entriesCloseAt(opens, deadline, config.schedule);
  if (close <= now) refuse("ScheduleOutOfRange");
  const windowOk = deadline - opens >= BigInt(formats.cakeMinWindowSecs);
  if (!windowOk || close - opens < BigInt(formats.cakeMinEntrySecs)) refuse("WindowOutOfRange");
  const review = reviewWindowSecs(now, deadline, config.schedule);
  checkPriceSubjects(ask, cluster, opens, deadline);
  const subjects = potStoredSubjects(ask, cluster);
  const keyOf = (s: (typeof subjects)[number]) =>
    bytesToHex(s.source === SubjectSource.PythPrice ? s.feedId : keyBytes(s.account));
  checkOrder(subjects, keyOf);
  if (stamps) checkCurvesBirth(ask, i.curves);
  if (ask.format === Format.Ranges) {
    if (source === SubjectSource.PythPrice)
      await checkLevelBirth({ ask, subjects, live: i.live ?? null, config, chain });
    else checkClockBirth({ ask, content, chain, pace: i.pace ?? null, projected: projectedStart });
  } else if (isAbsoluteRace(ask)) {
    await checkRaceBirth({ ask, subjects, live: i.lives ?? [], config, chain });
  } else if (ask.format === Format.When && source === SubjectSource.Clock) {
    checkWhenBirth(ask, chain, i.pace ?? null);
  }
  const questionKey = potQuestionKey(potContentHash(ask, content, subjects), currency);
  requireCreatable(i.accounts.pot);
  requireCreatable(i.accounts.vault);
  requireNewQuestion(i.accounts.question);
  return {
    ok: true,
    tier,
    currency,
    entriesCloseAt: close,
    reviewWindowSecs: review,
    minEntryLamports: minEntry,
    payment,
    questionKey,
    pot: await potAddress(questionKey),
    question: await questionAddress(questionKey),
  };
}

/** The preview's verdict on a pot opening: what the program would store and charge, or its first refusal. */
export async function validatePotOpen(input: PotOpenCheckInput): Promise<PotOpenCheck> {
  try {
    return await check(input);
  } catch (error) {
    if (isRefusal(error)) return { ok: false, refusal: error };
    throw error;
  }
}

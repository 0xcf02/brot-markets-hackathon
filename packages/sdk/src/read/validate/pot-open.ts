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

import { Format, SubjectSource } from "../../idl/generated/types";
import type { GlobalConfig, OpeningCredits } from "../accounts";
import { bytesToHex } from "../bytes";
import { clusterFromName } from "../clusters";
import { Currency, PROGRAM_ID, Tier } from "../constants";
import { isRefusal, refuse, type BrotRefusal } from "../errors";
import { checkDuration, entriesCloseAt, reviewWindowSecs } from "../math/schedule";
import { questionAddress } from "../pdas";
import { potAddress } from "../pdas-questions";
import type { PotAsk } from "../pot-ask";
import { potContentHash, potExpandedContent, potQuestionKey, potStoredSubjects } from "../pot-key";
import type { FetchedAccount, Payment } from "../quote";
import type { ChainTime } from "../rpc";
import { checkOrder, projectedStart, type EpochPace } from "./cake-create";
import { checkClockBirth, checkLevelBirth, checkPriceSubjects } from "./pot-level";
import { requireCreatable, requireNewQuestion, type AccountShape } from "./open-accounts";
import { openingTier } from "./open-rules";
import { openingCurrency } from "./open-v1";
import { charge, checkHandler, type PotOpenCheckInput, type PotOpenPath } from "./pot-open-handler";

export type { PotOpenCheckInput, PotOpenPath };
import { isAbsoluteRace, checkRaceBirth, checkStampBounds, checkWhenBirth } from "./pot-birth-new";
import { counterSubjectsAtBirth } from "./cake-counters";
import { checkPotFields, checkPotShape } from "./pot-shape";
import { potOnCounters } from "./pot-shape-counters";
import { isNewPotFormat } from "./pot-shape-new";
import { checkCurvesBirth, checkPotShapeStamps, isStampsAsk, potStampHouseDemo } from "./pot-shape-stamps";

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

const keyBytes = (a: string) => Uint8Array.from(getAddressEncoder().encode(a as never));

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
  // Sprint 54: a counter is cheap to move, so it opens only as a house demonstration that names an operator (as a curve's).
  const counted = potOnCounters(ask, source);
  if (stamps || counted) potStampHouseDemo(i.path, i.operators);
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
  let subjects = potStoredSubjects(ask, cluster);
  // The counters' baselines are read at this slot, into each subject's record (`counters_birth::at_birth`, the pools passed first).
  if (counted) subjects = counterSubjectsAtBirth(ask, formats, i.pools ?? [], subjects).subjects;
  const keyOf = (s: (typeof subjects)[number]) =>
    bytesToHex(s.source === SubjectSource.PythPrice ? s.feedId : keyBytes(s.account));
  checkOrder(subjects, keyOf);
  if (stamps) checkCurvesBirth(ask, i.curves);
  // Sprint 52: a guess on a price is a level as F5's: the feed's live account at birth, no answer decided (it names no bound).
  if (counted) {
    // A counter reads nothing else at birth (`opening_new::birth`: F7 on a counter and F4 and F11 fall to `Ok`).
  } else if (ask.format === Format.Ranges || ask.format === Format.Guess) {
    if (source === SubjectSource.PythPrice)
      await checkLevelBirth({ ask, subjects, live: i.live ?? null, config, chain });
    else checkClockBirth({ ask, content, chain, pace: i.pace ?? null, projected: projectedStart });
  } else if (isAbsoluteRace(ask)) {
    await checkRaceBirth({ ask, subjects, live: i.lives ?? [], config, chain });
  } else if (ask.format === Format.When && source === SubjectSource.Clock) {
    checkWhenBirth(ask, chain, i.pace ?? null);
  } else if (ask.format === Format.When && source === SubjectSource.DbcGraduation) {
    checkStampBounds(ask, chain.unixTimestamp);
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

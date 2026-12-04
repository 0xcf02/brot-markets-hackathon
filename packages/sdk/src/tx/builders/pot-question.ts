/**
 * Purpose: a pot's question as an opening names it (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 5.1 and 8.2;
 *          programs/brot-markets/src/instructions/pots/arguments.rs `PotQuestion`, 206 bytes): the format, the counts,
 *          the compact content (`PotContent`, 153 bytes: the deadline, a stake-pool question's two epochs, the order,
 *          and eight values the format reads: a race's four targets; a guess's minimum, maximum and step; otherwise up
 *          to seven bounds and then the threshold) and the ten subject arguments. The program writes `opens_at` from
 *          its own Clock and the currency from the opening, and expands the rest to the canonical 370 bytes before any
 *          check or hash. Shared by the two openings' builders (./pot.ts) and the SDK's mirror of the question's key.
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot's builders)
 */
import type { Address } from "@solana/kit";

import { Direction, Format, SubjectSource, type PotQuestionArgs } from "../../idl/generated/types";
import { isCounterSource } from "../../read/chain/counters";
import { feedsOf } from "../../read/feeds";
import { sponsoredPriceAddress } from "../../read/pdas";
import { POT_VALUES, type PotAsk } from "../../read/pot-ask";
import { CAKE_MAX_SUBJECTS } from "./cake";

export { POT_VALUES, type PotAsk, type PotSubjectAsk } from "../../read/pot-ask";

/** `PotQuestion` as arguments, every field left out zero (no field is optional, D-j). */
export function potQuestionArgs(ask: PotAsk): PotQuestionArgs {
  return {
    format: ask.format,
    subjectCount: ask.subjects.length,
    answerCount: ask.answerCount,
    content: {
      deadlineAt: ask.deadlineAt,
      epochStart: ask.epochStart ?? 0n,
      epochEnd: ask.epochEnd ?? 0n,
      orderDesc: ask.orderDesc ?? false,
      values: [...(ask.values ?? []), ...Array<bigint>(POT_VALUES).fill(0n)].slice(0, POT_VALUES),
    },
    subjects: Array.from({ length: CAKE_MAX_SUBJECTS }, (_, i) => {
      const s = ask.subjects[i];
      return {
        source: s?.source ?? SubjectSource.PythPrice,
        field: s?.field ?? 0,
        group: s?.group ?? 0,
        direction: s?.direction ?? Direction.Above,
        feedIndex: s?.feedIndex ?? 0,
      };
    }),
  };
}

/**
 * F5 on a price is a level format: the opening passes the feed's own sponsored price account after the listed slots and before
 * a USDC tail (`opening.rs`: `live_len`), which it checks and reads at birth (`opening_level.rs`). `null` for any other
 * question (a Clock question reads no account). The devnet build's feed list, the only build with a pot.
 */
export async function levelAccountOf(ask: PotAsk): Promise<Address | null> {
  const first = ask.subjects[0];
  if ((ask.format !== Format.Ranges && ask.format !== Format.Guess) || first?.source !== SubjectSource.PythPrice)
    return null;
  const entry = feedsOf("devnet")[first.feedIndex ?? 0];
  if (!entry) throw new RangeError(`feed ${first.feedIndex} is past the devnet list (FeedNotOnList)`);
  return (await sponsoredPriceAddress(entry[0])) as Address;
}

/**
 * A race on ABSOLUTE targets (F8 on Pyth prices, the subjects' `field` 0) passes each subject's own sponsored price account after
 * the listed slots, in subject order, read-only, before a USDC tail (`opening_new.rs`: `levels`); empty for any other question,
 * a race on percent targets included, which has no price at birth. The devnet build's feed list.
 */
export async function raceAccountsOf(ask: PotAsk): Promise<Address[]> {
  const first = ask.subjects[0];
  if (ask.format !== Format.Race || first?.source !== SubjectSource.PythPrice || (first.field ?? 0) !== 0) return [];
  return Promise.all(
    ask.subjects.map(async (s) => {
      const entry = feedsOf("devnet")[s.feedIndex ?? 0];
      if (!entry) throw new RangeError(`feed ${s.feedIndex} is past the devnet list (FeedNotOnList)`);
      return (await sponsoredPriceAddress(entry[0])) as Address;
    }),
  );
}

/** The shape a builder refuses: the counts and the key's size; the program decides everything else. */
export function potAskShape(ask: PotAsk, questionKey: Uint8Array) {
  if (ask.subjects.length < 1 || ask.subjects.length > CAKE_MAX_SUBJECTS)
    throw new RangeError(`a pot's Cake reads 1 to ${CAKE_MAX_SUBJECTS} subjects`);
  if (questionKey.length !== 32) throw new RangeError("a question key is 32 bytes");
  if ((ask.values?.length ?? 0) > POT_VALUES)
    throw new RangeError(`a pot's content holds at most ${POT_VALUES} values`);
  // The program takes no account after the listed ones but a level format's price, a stamp question's curves and a counter question's
  // pools or vaults (below).
  if ((ask.livePrices?.length ?? 0) > 0)
    throw new RangeError("this build's program takes no live price list at an opening");
  const stamps = ask.subjects.every((s) => s.source === SubjectSource.DbcGraduation);
  const counters = ask.subjects.every((s) => isCounterSource(s.source));
  if (ask.subjects.some((s) => s.account !== undefined) && !stamps && !counters)
    throw new RangeError("only a question on DBC curves or on counters passes a subject account at an opening");
  if (stamps && ask.subjects.some((s) => s.account === undefined))
    throw new RangeError("a question on DBC curves names each curve by its account");
  if (counters && ask.subjects.some((s) => s.account === undefined))
    throw new RangeError("a question on counters names each pool or vault by its account");
}

/**
 * A question on DBC stamps (F4, question 68) passes one curve a subject, in subject order, read-only, first after the listed
 * slots and before a USDC tail (`opening.rs`: `live_len`); empty for any other question.
 */
export const curvesOf = (ask: PotAsk): Address[] =>
  ask.subjects[0]?.source === SubjectSource.DbcGraduation ? ask.subjects.map((s) => s.account!) : [];

/**
 * A question on counters (Sprint 54: F4, F11 and F7 on a DAMM v2 or CLMM pool's fee counters or a Kamino vault's) passes one pool or vault a
 * subject, in subject order, read-only, in the same place as a curve (`opening_level::live_len`: after the listed slots, before a USDC tail);
 * empty for any other question.
 */
export const countersOf = (ask: PotAsk): Address[] =>
  ask.subjects[0] !== undefined && isCounterSource(ask.subjects[0].source) ? ask.subjects.map((s) => s.account!) : [];

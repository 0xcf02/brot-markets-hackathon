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
import { CAKE_MAX_SUBJECTS } from "./cake";

/** The most live price accounts a level format passes at opening (section 8.2). */
export const POT_LIVE_PRICES_MAX = 4;
/** The compact content's values (`PotContent.values`). */
export const POT_VALUES = 8;

/** One subject as a pot's opener names it: a price by its feed index, any other by the account the opening reads. */
export type PotSubjectAsk = {
  source: SubjectSource;
  field?: number;
  group?: number;
  direction?: Direction;
  /** A price subject's index in this cluster's compiled feed list (`feeds.rs`). */
  feedIndex?: number;
  /** The account a subject read at opening passes after the listed slots; none for a price subject. */
  account?: Address;
};

/** A pot's question: its format, its counts, its subjects and its compact content. */
export type PotAsk = {
  format: Format;
  answerCount: number;
  subjects: readonly PotSubjectAsk[];
  deadlineAt: bigint;
  /** A stake-pool question's E0 and E1; zero or left out for any other source. */
  epochStart?: bigint;
  epochEnd?: bigint;
  /** F4 and F11: false for "most", true for "least". */
  orderDesc?: boolean;
  /** What the format reads, at most eight (module documentation); every value left out is zero. */
  values?: readonly bigint[];
  /** A level format's live price accounts, in subject order (at most four). */
  livePrices?: readonly Address[];
};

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

/** The shape a builder refuses: the counts and the key's size; the program decides everything else. */
export function potAskShape(ask: PotAsk, questionKey: Uint8Array) {
  if (ask.subjects.length < 1 || ask.subjects.length > CAKE_MAX_SUBJECTS)
    throw new RangeError(`a pot's Cake reads 1 to ${CAKE_MAX_SUBJECTS} subjects`);
  if (questionKey.length !== 32) throw new RangeError("a question key is 32 bytes");
  if ((ask.values?.length ?? 0) > POT_VALUES)
    throw new RangeError(`a pot's content holds at most ${POT_VALUES} values`);
  if ((ask.livePrices?.length ?? 0) > POT_LIVE_PRICES_MAX)
    throw new RangeError(`a level format passes at most ${POT_LIVE_PRICES_MAX} live price accounts`);
  for (const s of ask.subjects) {
    if (s.source === SubjectSource.PythPrice && s.account !== undefined)
      throw new RangeError("a price subject names its feed by index and passes no account");
  }
}

/**
 * Purpose: a pot's question as an opener names it (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 5.1 and 8.2;
 *          programs/brot-markets/src/instructions/pots/arguments.rs `PotQuestion`): the format, the counts, the compact
 *          content (the deadline, a stake-pool question's two epochs, the order, and eight values the format reads: a
 *          race's four targets; a guess's minimum, maximum and step; otherwise up to seven bounds and then the threshold)
 *          and the subjects. Types and two limits only, so `read` (the question key, the opening's check) and `tx` (the
 *          builders) share one shape.
 * Version: 0.1.0 (moved out of tx/builders/pot-question.ts, which re-exports it)
 * Sprint:  49 (lane qw: the pot in the SDK)
 */
import type { Address } from "@solana/kit";

import type { Direction, Format, SubjectSource } from "../idl/generated/types";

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
  /**
   * The account a subject read at opening passes after the listed slots (in subject order, first of all, before a USDC tail): a DBC curve
   * (question 68) or, since Sprint 54, a DAMM v2 or CLMM pool or a Kamino vault whose counter the subject names (F4, F11 and F7 on counters).
   * A builder refuses one on any other question (the program would: `TokenTailNotExpected`).
   */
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
  /** A level format's live price accounts: none in this build (a builder refuses any, as `account`). */
  livePrices?: readonly Address[];
};

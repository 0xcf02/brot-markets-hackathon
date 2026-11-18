/**
 * Purpose: the manipulable sentence by rule on today's kinds (QUESTION-FORMATS-SPEC 1.0.2 sections 3.2 and 14; FD
 *          2026-11-17, Q-20a and F-09 option 2): each kind whose source section 3.2 marks "Yes" (moved cheaply), with
 *          who can move its number, and the sentence a page shows for it, chosen by that source. A Pyth price (kinds
 *          0 and 8) is not moved cheaply, and kind 6 is retired: they carry none.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 *
 * The specification names the sentence for a stake pool's size and a validator's stake ("Anyone with money": a
 * deposit, a delegation; questions 21, 22, 23 and 75). For K1 (burning), K2 (locking LP), K5 (buying out the curve)
 * and K7 (trading in the pool) it says the sentence is "chosen by its source in the catalogue" and gives the owner's
 * sentence for "a project's own goal, such as 'we will burn 10% of the supply'", but assigns neither sentence to those
 * four kinds. Their rows below are this lane's proposal [PROP], `confirmed: false`, so no page shows them until the
 * founders confirm the source's sentence; flipping `confirmed` is the whole change then.
 */
import { ReaderKind } from "../../idl/generated/types";
import { MANIPULABLE, type Mover, type Words } from "./words";

export type ManipulableKind = {
  mover: Mover;
  /** The founders gave this kind's sentence (section 14); `false`: a proposal, shown nowhere yet. */
  confirmed: boolean;
  /** How the number moves, as section 3.2's last column says it. */
  how: string;
};

export const MANIPULABLE_KINDS: Readonly<Partial<Record<ReaderKind, ManipulableKind>>> = {
  [ReaderKind.StakePoolTvlAtLeast]: { mover: "anyone-with-money", confirmed: true, how: "a deposit moves it" },
  [ReaderKind.StakeAtLeast]: { mover: "anyone-with-money", confirmed: true, how: "delegations move it" },
  // [PROP] The owner's sentence: section 14's own example of it is a burn ("we will burn 10% of the supply").
  [ReaderKind.SupplyAtMost]: { mover: "operator", confirmed: false, how: "burning" },
  // [PROP] The owner's sentence: locking a pool's LP is a project's own goal, as a burn is.
  [ReaderKind.DammV2LockedAtLeast]: { mover: "operator", confirmed: false, how: "locking LP" },
  // [PROP] A third party's money: anyone who pays the rest of the curve completes it.
  [ReaderKind.DbcGraduated]: { mover: "anyone-with-money", confirmed: false, how: "buying out the curve" },
  // [PROP] A third party's money: anyone trading in the pool moves its price.
  [ReaderKind.PoolPriceAverage]: { mover: "anyone-with-money", confirmed: false, how: "trading in the pool" },
};

/** Whether section 3.2 marks the kind's source "Yes" (moved cheaply), confirmed sentence or not. */
export const kindIsManipulable = (kind: ReaderKind): boolean => MANIPULABLE_KINDS[kind] !== undefined;

/** The sentence a page of a campaign of `kind` shows, in both languages; `null` when none is due or confirmed yet. */
export function manipulableSentence(kind: ReaderKind): Words | null {
  const rule = MANIPULABLE_KINDS[kind];
  return rule?.confirmed ? MANIPULABLE[rule.mover] : null;
}

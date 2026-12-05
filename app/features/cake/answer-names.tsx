/**
 * Purpose: the two answers' names a page writes for a campaign's sides (QUESTION-FORMATS-SPEC 1.0.3 section 14: "Above"
 *          and "Below", or a duel's two names, in place of YES and NO on kind 19), handed down by one provider around a
 *          campaign's page or card, so every side word under it (the buttons, the estimate, the review, the pot, the
 *          payout, the result) says the same thing. YES and NO for every other kind, and where no provider is set.
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 */
"use client";

import { createContext, useContext } from "react";

import { SITE_WORDS } from "@brot/sdk/read";

import { YES_NO, type AnswerNames } from "./view";

const Names = createContext<AnswerNames>(YES_NO);

/** Around a campaign's page or card: the names its two sides go by. */
export const AnswerNamesProvider = Names.Provider;

/** The names of the two sides under the nearest provider. */
export const useAnswerNames = (): AnswerNames => useContext(Names);

/** A result's word ("YES", "NO", or another such as "VOID", kept) by the names under the nearest provider. */
export function useResultWord(): (result: string) => string {
  const names = useContext(Names);
  return (result) => (result === "YES" ? names.yes : result === "NO" ? names.no : result);
}

/** A side button's word: YES or NO, or on kind 19 section 14's "Join <answer>" ("Join SOL"). */
export function useJoinLabel(): (side: "yes" | "no") => string {
  const names = useContext(Names);
  return (side) => (names === YES_NO ? names[side] : SITE_WORDS.join.en.replace("<answer>", names[side]));
}

/** A side's name ("yes" or "no") under the nearest provider. */
export function useSideName(): (side: "yes" | "no") => string {
  const names = useContext(Names);
  return (side) => (side === "yes" ? names.yes : names.no);
}

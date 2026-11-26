/**
 * Purpose: the types of what a pot's page says (split from ./model.ts in Sprint 51's fix round): one answer of the page and the page as
 *          data. Pure types; ./model.ts builds them.
 * Version: 0.1.0
 * Sprint:  50 (lane qw); 51
 */
import type { PotPublicView } from "@brot/sdk/read";

/** One answer of the page. */
export type AnswerCard = {
  index: number;
  name: string;
  /** Early money on it. */
  money: bigint;
  moneyText: string;
  /** Its share of the early money in whole percent (0 for an empty answer, never hidden). */
  percent: number;
  empty: boolean;
  /** What an entry of 1 SOL (1 USDC) made now would receive if the answer won, as the pot stands; `null` once nothing can join. */
  payLine: string | null;
  /** "Join <answer>", or `null` once entries are closed. */
  join: string | null;
  /** The wallet's money on it, when it has any, and the same as it is read. */
  mine: bigint | null;
  mineText: string | null;
  /** The answer won and the result is final (the pot's own winners once the snapshot is taken). */
  winner: boolean;
  /** The answer is the result as read, while the review can still change it. */
  leading: boolean;
  /** The subject's change, once the Cake resolved and both its records exist. */
  change: string | null;
};

export type PotPageModel = {
  /** The question, in a sentence. */
  question: string;
  kind: string;
  state: PotPublicView;
  stateWord: string;
  stateLine: string;
  answers: AnswerCard[];
  usdc: boolean;
  standing: string;
  /** The notes under the answers, in order; each is one sentence. */
  notes: string[];
  closeLine: string;
  endsLine: string;
  measuredLine: string | null;
  rentLine: string;
  reviewLine: string | null;
  backstopLine: string | null;
  /** The tip under the answers that says the figures are for 1 SOL, while entries are open. */
  payTip: string | null;
  weightLines: string[];
  mineLine: string | null;
  demo: boolean;
  tied: boolean;
  progress: string | null;
};

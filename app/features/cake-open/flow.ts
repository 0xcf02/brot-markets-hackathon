/**
 * Purpose: kind 19's opening as values (Sprint 48's fix round, red team H1 and L7): its steps, the review holding the
 *          question and the draft it prepared (what the review shows and what is signed, never the live draft), the
 *          check that a question is still the one prepared, the step an outcome leads to, and this box's own retry
 *          guard, its keys apart from the main box's so neither box resumes the other's attempt. Pure.
 * Version: 0.1.0
 * Sprint:  48 (lane qw, the fix round)
 */
import type { CakeQuestion } from "@brot/sdk/read";

import type { Failure } from "../entry/failures";
import type { KeyValueStore } from "../entry/retry-guard";
import { stepAfter, type OpenFlow } from "../open-campaign/flow-state";
import type { PendingOpening } from "../open-campaign/retry-guard";
import type { OpenOutcome, ReadyOpening } from "../open-campaign/submit";
import type { CakeDraft } from "./question";

export type CakeFlow =
  | Exclude<OpenFlow, { step: "review" | "recent" | "failed" }>
  | { step: "failed"; failure: Failure; cost: "nothing" | "fee" | "unknown"; resume?: PendingOpening }
  | {
      step: "review";
      ready: ReadyOpening;
      record: PendingOpening;
      creator: string;
      /** The question prepared and signed, the draft it came from, and its epochs: what the review shows. */
      question: CakeQuestion;
      draft: CakeDraft;
      epochs?: { e0: bigint; e1: bigint };
    }
  | { step: "timing" };

/** The step an outcome leads to (the main box's rule): only "done" or "failed" ever comes back. */
export function after(outcome: OpenOutcome): CakeFlow {
  const next = stepAfter(outcome, null);
  return next.step === "done" || next.step === "failed" ? next : { step: "idle" };
}

const text = (q: CakeQuestion | null) =>
  q === null ? "" : JSON.stringify(q, (_, v) => (typeof v === "bigint" ? `${v}n` : v));

/** Two questions are the same question: every field, the subjects in order. */
export const sameQuestion = (a: CakeQuestion | null, b: CakeQuestion | null): boolean =>
  a !== null && b !== null && text(a) === text(b);

/** The key prefix of this box's retry guard: its attempts are its own. */
export const CAKE_STORE_PREFIX = "kind19:";

/** The browser's store under this box's own keys. */
export function prefixedStore<S extends KeyValueStore>(
  store: S,
  prefix: string,
): KeyValueStore & { persists: boolean } {
  return {
    get persists() {
      return (store as S & { persists?: boolean }).persists ?? false;
    },
    getItem: (key) => store.getItem(prefix + key),
    setItem: (key, value) => store.setItem(prefix + key, value),
    removeItem: (key) => store.removeItem(prefix + key),
  };
}

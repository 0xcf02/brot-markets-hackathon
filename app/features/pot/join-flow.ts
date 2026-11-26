/**
 * Purpose: the pot join's flow as plain data (Sprint 50's fix round, the red team's H-2 and the privacy review's L1 and L2),
 *          so a test reads it without a page: the steps (a failure by what is known of it: preparing, the wallet did not send,
 *          sent and not seen, a message for another wallet), the key of the panel (an answer, a wallet and an opening each
 *          start a new panel, so a review prepared for one never stays under another), the rule that a review is drawn and
 *          signed only for the answer, wallet and opening it was prepared for, and a refusal in the page's own words.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { isRefusal } from "@brot/sdk/read";
import type { PreparedPotJoin } from "@brot/sdk/tx";

import { refusalSaid, saidText } from "./copy-open";

export type ReadyPotJoin = Extract<PreparedPotJoin, { ok: true }>;

export type JoinFlow =
  | { step: "idle" }
  | { step: "preparing" }
  /** What the program or the pot says no to, in the page's words; nothing was signed. */
  | { step: "refused"; why: string }
  | { step: "review"; answer: number; wallet: string; amount: bigint; turbo: boolean; ready: ReadyPotJoin }
  | { step: "sending" }
  | { step: "landed"; signature: string | null }
  /** The preparation failed: the page's own short line; the cause stays out of it. */
  | { step: "failed" }
  /** The wallet gave no signature back. */
  | { step: "declined" }
  /** The wallet sent it and its end could not be seen: look before trying again. */
  | { step: "unsure" }
  /** The prepared message is for another wallet than the one connected now. */
  | { step: "signer" };

/** What is signed for: the answer, the wallet and the opening (the pot's `opens_at`) a join is prepared against. */
export type JoinFor = { wallet: string | null; opening: string; answer: number };

/** The panel's key: a change of answer, wallet or opening mounts a new panel, with no flow of the old one. */
export const panelKey = (f: JoinFor) => `${f.answer}:${f.wallet ?? "none"}:${f.opening}`;

/** The review that may be drawn and signed here: only the one prepared for this answer and this wallet. */
export function reviewOf(flow: JoinFlow, f: JoinFor): Extract<JoinFlow, { step: "review" }> | null {
  return flow.step === "review" && flow.answer === f.answer && flow.wallet === f.wallet ? flow : null;
}

/** A failure of a preparation as a flow step: a refusal in the page's own words, anything else its short line. */
export function failureOf(error: unknown): Extract<JoinFlow, { step: "refused" | "failed" }> {
  return isRefusal(error) ? { step: "refused", why: saidText(refusalSaid(error.errorName)) } : { step: "failed" };
}

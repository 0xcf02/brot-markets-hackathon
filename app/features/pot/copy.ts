/**
 * Purpose: the words of a pot's pages (QUESTION-FORMATS-SPEC 1.0.5 section 14; Sprint 50): section 14's own, verbatim from
 *          the SDK's `SITE_WORDS` ("Join <answer>", "The tied answers win", "The smallest change, which can be a rise",
 *          the empty answer's sentence, the time weight's two, the house demonstration), and this lane's proposals [PROP]
 *          for what section 14 leaves to the page: the kinds' names, the state words, the F-07 note, the rent, the prize's
 *          return, the standing, the entry close and a preparation's short refusal. English only (FD 2026-11-24). Never
 *          "market", "bet", "devnet", "long", "short", "odds", "race", "over/under" or "dead heat"; no line names Brot as
 *          the cause of a void ("a technical failure"). Shown only while the pot's format is on (./gate.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { Format, potVoidClass, SITE_WORDS, VoidReason } from "@brot/sdk/read";

const unit = (usdc: boolean) => (usdc ? "USDC" : "SOL");
/** Section 14's sentences say "each SOL"; a USDC pot says "each USDC" [PROP]. */
const eachUnit = (text: string, usdc: boolean) => (usdc ? text.replace(/each SOL/g, "each USDC") : text);

export const POT_COPY = {
  /** [PROP] The kind's name by its format, as kind 19's follows its own. */
  kindOf: (format: number | string | null | undefined): string =>
    format === Format.MultipleChoice || format === "MultipleChoice"
      ? "Multiple choice"
      : format === Format.Ranges || format === "Ranges"
        ? "Ranges"
        : "A question with several answers",
  /** Section 14: "Join <answer>" ("Join SOL"). */
  join: (answer: string) => SITE_WORDS.join.en.replace("<answer>", answer),
  /** Section 14: "Join SOL · 2 SOL" where the answer is also the currency. */
  joinWith: (answer: string, amount: string) => `${SITE_WORDS.join.en.replace("<answer>", answer)} · ${amount}`,
  /** Section 14: the tied answers. */
  tied: SITE_WORDS.tieMany.en,
  /** Section 14: "falls most" is the smallest change. */
  fallsMost: SITE_WORDS.fallsMost.en,
  /** Section 14 (Q-9c): the sentence under a "falls most" question. */
  fallsMostNote: (smallest: string) => `${smallest}: ${SITE_WORDS.fallsMost.en}.`,
  /** Section 14: the house demonstration. */
  demo: SITE_WORDS.houseDemo.en,
  /** Section 14 (R-1): the time weight's two sentences. */
  weight: (usdc = false) => eachUnit(SITE_WORDS.weight.en, usdc),
  weightNow: (counts: string, usdc = false) => eachUnit(SITE_WORDS.weightNow.en.replace("X", counts), usdc),
  /** Section 14 (R-2): an empty answer, with what each unit receives if it wins. */
  empty: (pays: string, usdc = false) => eachUnit(SITE_WORDS.emptyAnswer.en.replace("X", pays), usdc),
  /** [PROP] A crowded answer, with what each unit entered now receives at least, if it wins. */
  pays: (pays: string, usdc: boolean) => `If it wins, each ${unit(usdc)} entered now receives at least ${pays}`,
  /** [PROP] Section 14's F-07: every entry sits on one answer (the fee is the pot's own, in %). */
  oneAnswer: (fee: string) =>
    `Every entry is on one answer. A small entry on another answer changes how this pot pays: if no entry is on the winning answer, nobody is right, Brot keeps ${fee} of all entries and the rest goes back.`,
  /** [PROP] The opening's rent, which comes back at close (section 7.1). */
  rent: (sol: string) => `Opening this question locks about ${sol} SOL in rent. It comes back when the pot closes.`,
  /** [PROP] Section 14: the opening prize goes back to its payer when nobody is right. */
  prizeBack: "If nobody is right, the opening prize goes back to whoever paid it.",
  /** [PROP] The live standing, one line. */
  standing: (total: string, answers: number, holding: number, usdc: boolean) =>
    `${total} ${unit(usdc)} entered so far, on ${holding} of ${answers} answers`,
  /** [PROP] The effective entry close (section 3.4): the clock's, and the lock's where it comes first. */
  closeLabel: "Entries close",
  closeLock: "or when the question locks, if that comes first",
  /** [PROP] A wallet's several answers (section 7.7). */
  mine: (names: readonly string[]) =>
    names.length === 1 ? `You are on ${names[0]}.` : `You are on ${names.length} answers: ${names.join(", ")}.`,
  /** [PROP] The state words (the pot's `PotPublicView.state`). */
  state: {
    Open: "Open",
    Closed: "Entries closed",
    InReview: "In review",
    Final: "Final",
    Paid: "Paid",
    Void: "Void",
    Refunded: "Refunded",
  },
  /** [PROP] What the state means, one short line each; "Final" is the site's word for a decided pot nobody has paid yet. */
  stateLine: {
    Open: "Entries are open.",
    Closed: "No more entries. The answer is read at the deadline.",
    InReview: "The result is read. It can be confirmed or contested before it is final.",
    Final: "The question is decided. Payments follow.",
    Paid: "The winners are paid.",
    Void: "This question was voided. Every entry comes back.",
    Refunded: "Nobody entered, or the pot was cancelled: the opening prize comes back.",
  },
  /** [PROP] Payments in progress: entries paid of all, once the snapshot is taken. */
  progress: (paid: number, all: number) => `${paid} of ${all} entries paid`,
  /** [PROP] The page's short refusal of a failed preparation (privacy L1): never the signer's, the pot's or an account's. */
  failed: "Something went wrong preparing this. Nothing was signed.",
  failedTip: "Try again in a minute. If it keeps happening, tell us.",
  /** [PROP] A void's line by reason: what happened, no cause named. */
  voided: (reason: VoidReason): string =>
    reason === VoidReason.CreatorCancelled
      ? "The creator cancelled this question before anyone entered."
      : potVoidClass(reason) === "HouseFailure"
        ? "This question was voided through a technical failure. Every entry comes back, and so does the opening fee."
        : "This question was voided. Every entry comes back.",
  /** [PROP] The house demonstration's line where it cannot be told. */
  maybeDemo: "This may be a demonstration.",
  notFound: "This question is not open here.",
} as const;

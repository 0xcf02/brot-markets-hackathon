/**
 * Purpose: the words of a pot's pages (QUESTION-FORMATS-SPEC 1.0.5 section 14; Sprint 50): section 14's own, verbatim from
 *          the SDK's `SITE_WORDS` ("Join <answer>", "The tied answers win", "The smallest change, which can be a rise",
 *          the empty answer's sentence, the time weight's two, the house demonstration), and this lane's proposals [PROP]
 *          for what section 14 leaves to the page: the kinds' names, the state words, the F-07 note, the rent, the prize's
 *          return, the standing, the entry close and a preparation's short refusal. English only (FD 2026-11-24). Never
 *          a word the brand and section 14 bar (tests/site/pot-page.test.ts lists them); no line names Brot as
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
    Final: "Result final",
    Paid: "Paid",
    Void: "Void",
    Refunded: "Refunded",
  },
  /** [PROP] What the state means, one short line each; "Final" is the site's word for a decided pot nobody has paid yet. */
  stateLine: {
    Open: "Entries are open.",
    Closed: "No more entries. The answer is read at the deadline.",
    InReview: "The result is read. It can be confirmed or contested before it is final.",
    Final: "The result is final. Payments follow.",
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
  /** [PROP] A Clock question locks its joins when the epoch it measures is over. */
  slotLock: "Joining stops when the epoch it measures is over: its average slot time is known then.",
  /** Section 14: a Clock question note. */
  paceNote: SITE_WORDS.clock.en,
  /** [PROP] A range includes its lower bound and excludes its upper one, said once under every ranges question. */
  rangeRule: "A range includes its lower bound and excludes its upper one.",
  /** [PROP] The creation box: its head, its refusals of an unfinished draft, its buttons. */
  open: {
    title: "Open a question with several answers",
    lede: "Ask which of three to eight prices rises or falls most, or where one closes. Anyone can join an answer until entries close.",
    review: "Review and sign",
    connect: "Connect a wallet to open one.",
    landed: "Your question is open.",
    view: "See it",
    boundsUsd: "Bounds in US dollars, from low to high, separated by commas",
    boundsMs: "Bounds in milliseconds, from low to high, separated by commas",
    gaps: {
      tickers: "Choose three to eight prices (one for ranges).",
      days: "Enter a whole number of days from 1 to 365.",
      bounds: "Enter two to seven bounds, each higher than the last.",
      price: "Reading the price. Try again in a moment.",
      pace: "Reading the network's pace. Try again in a moment.",
    },
  },
  /** [PROP] The list surfaces' titles and a wallet's row. */
  lists: {
    open: "Questions with several answers",
    recent: "Answered recently",
    mine: "Your questions with several answers",
    wins: "Your wins in questions with several answers",
  },
  result: (putIn: string, received: string) => `Put in ${putIn}, received ${received}`,
  unsettled: "Not paid yet.",
  /** [PROP] The page's lines where the reading failed or the pot cannot be drawn. */
  stale: "Showing the last reading. Trying again.",
  unread: "The pot could not be read. Trying again.",
  winner: "Winner",
  yours: (amount: string) => `Your entry: ${amount}`,
  /** [PROP] The join panel: its amount, the review's lead and its buttons. */
  join_: {
    amount: (usdc: boolean) => `Amount in ${usdc ? "USDC" : "SOL"}`,
    review: "Review",
    sign: "Sign in wallet",
    back: "Back",
    connect: "Connect a wallet to join.",
    signing: "Waiting for your wallet. Check what it shows against the lines above.",
    landed: "Joined. Your entry is in.",
    lead: "This is what your wallet will show. Reject anything that differs.",
    preparing: "Preparing your entry.",
    noAmount: "Enter an amount.",
    earlier:
      "An earlier attempt of yours already landed: your entry is on this answer. Look at it below before you add more.",
  },
} as const;

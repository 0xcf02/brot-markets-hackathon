/**
 * Purpose: the words of a pot's page (QUESTION-FORMATS-SPEC 1.0.5 section 14; Sprint 50): section 14's own, verbatim from the
 *          SDK's `SITE_WORDS` ("Join <answer>", "The tied answers win", "The smallest change, which can be a rise", the time
 *          weight's two sentences, the house demonstration), and this lane's proposals [PROP] for what section 14 leaves to the
 *          page: the kinds' names, the state words, the F-07 note, the rent, the prize's return, the standing, what an entry of
 *          a size would receive (never a rate per SOL and never a floor, Sprint 50's fix round), the entry close and a
 *          void's lines by reason. The creation box, the join panel, the refusals and the lists are in ./copy-open.ts and
 *          are part of `POT_COPY` too. English only (FD 2026-11-24). Never a word the brand and section 14 bar
 *          (tests/site/pot-page.test.ts lists them); no line names Brot as the cause of a void ("a technical failure").
 *          Shown only while the pot's format is on (./gate.ts).
 * Version: 0.2.0 (Sprint 50's fix round: the figures by amount, the state words by progress and mode, the void lines, the
 *          F-07 note with the creator's share, the rent, the measured period; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import { Format, potVoidClass, SITE_WORDS, VoidReason } from "@brot/sdk/read";

import { POT_FAILED, POT_JOIN, POT_LISTS, POT_OPEN } from "./copy-open";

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
        : format === Format.Race || format === "Race"
          ? // Section 14's name of F8, the one public word for it (never "race").
            "Which gets there first"
          : format === Format.When || format === "When"
            ? "When"
            : format === Format.HowMany || format === "HowMany"
              ? "How many"
              : format === Format.Ranking || format === "Ranking"
                ? "Ranking"
                : format === Format.Guess || format === "Guess"
                  ? "A guess"
                  : "A question with several answers",
  /** [PROP, Sprint 51] A race decided early: its touch book closed before the deadline and the review runs; nothing is paid yet. */
  decidedEarly: "Decided early, paying after the review. It can be confirmed or contested before it is final.",
  /** [PROP, Sprint 51's fix round] A contested result: not final until the contest is decided. */
  contested: "The result is contested. It is not final until the contest is decided.",
  /** [PROP, Sprint 51] The rules the four formats' pages say once, under the answers. */
  raceRule:
    "The first to reach its target at a whole minute wins; the same minute is a tie. If none does, None wins once every price has been read at the end.",
  /** A race on a house curve reaches no target at a minute: its stamp is the curve's own second. */
  stampRule: "The first to graduate wins; graduating in the same second is a tie.",
  /** [PROP, Sprint 51's fix round] What the program does: its boundaries are instants to the second. */
  periodRule: "A period starts at its first instant and ends just before the next one's.",
  equalRule: "A price that ends equal does not count.",
  rankRule: (lowestFirst: boolean) =>
    lowestFirst
      ? "Each answer lists the three from the lowest change to the highest."
      : "Each answer lists the three from the highest change to the lowest.",
  /** Section 14: "Join <answer>" ("Join SOL"). */
  join: (answer: string) => SITE_WORDS.join.en.replace("<answer>", answer),
  /** Section 14: the tied answers. */
  tied: SITE_WORDS.tieMany.en,
  /** Section 14: "falls most" is the smallest change. */
  fallsMost: SITE_WORDS.fallsMost.en,
  /** Section 14: the house demonstration. */
  demo: SITE_WORDS.houseDemo.en,
  /** Section 14 (R-1): the time weight's two sentences. */
  weight: (usdc = false) => eachUnit(SITE_WORDS.weight.en, usdc),
  weightNow: (counts: string, usdc = false) => eachUnit(SITE_WORDS.weightNow.en.replace("X", counts), usdc),
  /**
   * [PROP, replaces section 14's R-2 sentence "No one on this answer yet: if it wins, each SOL receives X", which no amount-
   * independent X makes true: the payout of an entry is not a rate per SOL] An empty answer: what a 1 SOL entry would receive.
   */
  empty: (pays: string, usdc = false) =>
    `No one on this answer yet: if it wins, a 1 ${unit(usdc)} entry receives ${pays} ${unit(usdc)} as the pot stands`,
  /** [PROP] A crowded answer: what a 1 SOL entry would receive as the pot stands (no floor: later entries lower it). */
  pays: (pays: string, usdc: boolean) =>
    `If it wins, a 1 ${unit(usdc)} entry now receives ${pays} ${unit(usdc)} as the pot stands`,
  /** [PROP] The tip under the answers: the figures are for 1 SOL. */
  payTip: "Type an amount under Join to see what it would receive.",
  /** [PROP] What the amount typed would receive if the answer won, as the pot stands. */
  quote: (answer: string, amount: string, pays: string, usdc: boolean) =>
    `If ${answer} wins, your ${amount} ${unit(usdc)} receives ${pays} ${unit(usdc)} as the pot stands now`,
  quoteTip: "Anyone who joins this answer after you lowers it.",
  /** [PROP] Section 14's F-07: every entry sits on one answer; nobody-right takes the fee and the creator's share (§7.4). */
  oneAnswer: (fee: string, share: string | null) =>
    `Every entry is on one answer. A small entry on another answer changes how this pot pays: if no entry is on the winning answer, nobody is right, Brot keeps ${fee} ${share === null ? "" : `and the creator ${share} `}of all entries and the rest goes back.`,
  /** [PROP] The opening's rent, which comes back at close (section 7.1): in the box, and on the page. */
  rent: (sol: string) => `Opening this question locks about ${sol} SOL in rent. It comes back when the pot closes.`,
  rentPage: (sol: string) =>
    `Opening this question locked about ${sol} SOL in rent. It comes back when the pot closes.`,
  /** [PROP] Section 14: the opening prize goes back to its payer when nobody is right. */
  prizeBack: "If nobody is right, the opening prize goes back to whoever paid it.",
  /** [PROP] The live standing, one line. */
  standing: (total: string, answers: number, holding: number, usdc: boolean) =>
    `${total} ${unit(usdc)} entered so far, on ${holding} of ${answers} answers`,
  /** [PROP, Sprint 51: the closed page] What a closed pot says where the live page says it in the present. */
  oneSidedClosed: "Every entry was on one answer, so each came back, less the fee.",
  standingClosed: (total: string, answers: number, holding: number, usdc: boolean) =>
    `${total} ${unit(usdc)} was entered, on ${holding} of ${answers} answers`,
  endsLabelPast: "The question ended",
  closedOn: (date: string) => `This pot closed ${date}.`,
  paidOut: (amount: string) => `Paid out: ${amount}`,
  /** [PROP] The question's end and the effective entry close (section 3.4): the clock's, and the lock's where it is earlier. */
  endsLabel: "The question ends",
  closeLabel: "Entries close",
  closeLock: "or when the question locks, if that comes first",
  /** [PROP] A Clock question past its lock: entries closed when the epoch it measures began. */
  locked: "Entries closed when the question locked.",
  /** [PROP] A measured period: "From the opening (date, time) to <date>" (Ronaldo's rule). */
  measured: (from: string, to: string) => `From the opening (${from}) to ${to}`,
  /** [PROP] Each subject's change once both its records exist: "falls most" is the smallest, which can be a rise. */
  change: (percent: string) => `Change: ${percent}`,
  /** [PROP] A wallet's several answers (section 7.7). */
  mine: (names: readonly string[]) =>
    names.length === 1 ? `You are on ${names[0]}.` : `You are on ${names.length} answers: ${names.join(", ")}.`,
  /** [PROP] The state words (the page's `stateKey`: the SDK's state, the snapshot's mode and the payments' progress). */
  state: {
    Open: "Open",
    Closed: "Entries closed",
    InReview: "In review",
    Final: "Result final",
    Paying: "Payments under way",
    Paid: "Paid",
    Settled: "Settled",
    Void: "Void",
    Refunded: "Refunded",
  },
  /** [PROP] What the state means, one short line each. */
  stateLine: {
    Open: "Entries are open.",
    Closed: "No more entries. The answer is read at the deadline.",
    InReview: "The result is read. It can be confirmed or contested before it is final.",
    Final: "The result is final. Payments follow.",
    Paying: "Payments are being made.",
    Paid: "The winners are paid.",
    /** Nobody was paid as a winner: one answer only (`oneSided(<fee>)`) or none right (`nobodyRight`). */
    Settled: "Every entry is settled.",
    Void: "This question was voided. Every entry comes back.",
    Refunded: "Nobody entered: the opening prize comes back.",
  },
  oneSided: (fee: string) => `Every entry was on one answer, so each came back, less ${fee}.`,
  nobodyRight:
    "Nobody was right. Entries came back, less the fees, and the opening prize went back to whoever paid it.",
  /** [PROP] The review's end, and the lapse: a review nobody acted in is final when it ends. */
  reviewEnds: (date: string) => `The review ends ${date}.`,
  backstop: (date: string) => `If no one settles this pot by ${date}, every entry comes back.`,
  readWinner: "Result read, not final",
  /** [PROP] Payments in progress: entries paid of all, once the snapshot is taken. */
  progress: (paid: number, all: number) => `${paid} of ${all} entries paid`,
  /** [PROP] The page's short line where a preparation failed, and the lines after the wallet (./copy-open.ts). */
  failed: POT_FAILED.prepared[0],
  failedTip: POT_FAILED.prepared[1],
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
  /** [PROP] The page's lines where the reading failed or the pot cannot be drawn. */
  stale: "Showing the last reading. Trying again.",
  unread: "The pot could not be read. Trying again.",
  winner: "Winner",
  yours: (amount: string) => `Your entry: ${amount}`,
  result: (putIn: string, received: string) => `Put in ${putIn}, received ${received}`,
  unsettled: "Not paid yet.",
  open: POT_OPEN,
  join_: POT_JOIN,
  lists: POT_LISTS,
} as const;

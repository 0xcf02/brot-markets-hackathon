/**
 * Purpose: the words of a pot's creation box, its join panel and its lists (QUESTION-FORMATS-SPEC 1.0.5 section 14; Sprint 50,
 *          the fix round): the box's head and fields, the join panel's buttons and lines (a failure by what is known: nothing
 *          signed, the wallet did not send, or sent and not seen), the program's refusals in the page's own short line and a
 *          short tip (never the program's raw error text: the privacy review, L1), the lists' titles and a wallet's row. English
 *          only (FD 2026-11-24); none of it is approved yet [PROP]; shown only while the pot's format is on (./gate.ts).
 * Version: 0.1.1 (Sprint 57's fix round: a role key's refusal says the program's message for its class)
 * Sprint:  50 (lane qw, the fix round)
 */
import { BROT_ERROR_CODES, errorMessage, type BrotErrorName } from "@brot/sdk/read";

import { GAPS_NEW, ledeMore } from "./copy-open-formats";

/** A notice: one short line and its tip. */
export type Said = readonly [line: string, tip: string];

export const POT_OPEN = {
  title: "Open a question with several answers",
  /** [PROP] The lede says only what the shapes offered let the opener ask: the ranges only when one of them is offered. */
  lede: (offered: readonly string[]) => {
    if (offered.some((s) => s === "race" || s === "when" || s === "count" || s === "rank")) return ledeMore(offered);
    const choice = offered.some((s) => s === "rises" || s === "falls");
    const slot = offered.includes("slot");
    const ranges = offered.includes("ranges");
    const where =
      ranges && slot
        ? "where a price or the network's pace lands"
        : slot
          ? "where the network's pace lands"
          : "where a price closes";
    const ask = choice
      ? `which of three to eight prices rises or falls most${ranges || slot ? `, or ${where}` : ""}`
      : where;
    return `Ask ${ask}. Anyone can join an answer until entries close.`;
  },
  review: "Review and sign",
  connect: "Connect a wallet to open one.",
  landed: "Your question is open.",
  view: "See it",
  boundsUsd: "Bounds in US dollars, from low to high, separated by commas",
  boundsMs: "Bounds in milliseconds, from low to high, separated by commas",
  /** [PROP] The bounds as typed, read back in their units at the review step, so a scale error shows. */
  boundsAre: (read: string) => `Bounds: ${read}`,
  gaps: {
    tickers: "Choose three to eight prices (one for ranges).",
    days: "Enter a whole number of days from 1 to 365.",
    bounds: "Enter two to seven bounds, each higher than the last.",
    price: "Reading the price. Try again in a moment.",
    pace: "Reading the network's pace. Try again in a moment.",
    ...GAPS_NEW,
  },
} as const;

export const POT_JOIN = {
  amount: (usdc: boolean) => `Amount in ${usdc ? "USDC" : "SOL"}`,
  review: "Review",
  sign: "Sign in wallet",
  back: "Back",
  another: "Join another answer",
  connect: "Connect a wallet to join.",
  signing: "Waiting for your wallet. Check what it shows against the lines above.",
  landed: "Joined. Your entry is in.",
  lead: "This is what your wallet will show. Reject anything that differs.",
  preparing: "Preparing your entry.",
  noAmount: "Enter an amount.",
  earlier:
    "An earlier attempt of yours already landed: your entry is on this answer. Look at it below before you add more.",
  /** The answer a review is for, named in the page's own words above the wallet's lines. */
  answerIs: (answer: string) => `Answer: ${answer}`,
} as const;

/** What a failure says, by what is known of it. */
export const POT_FAILED = {
  /** The preparation failed: the wallet never saw it. */
  prepared: [
    "Something went wrong preparing this. Nothing was signed.",
    "Try again in a minute. If it keeps happening, tell us.",
  ],
  /** The wallet gave no signature back (it declined, or could not send). */
  declined: ["Your wallet did not send this.", "Try again when you are ready."],
  /** The wallet sent it and its end could not be seen. */
  unsure: ["Your wallet sent this, but we could not see it land.", "Look at your entries before trying again."],
  /** The prepared message is for another wallet than the one connected now. */
  signer: ["This was prepared for another wallet.", "Review it again with the wallet you have connected."],
} as const satisfies Record<string, Said>;

/** The refusals a join or an opening can meet before review, each in the page's words; any other says the first line. */
export const POT_REFUSALS: Partial<Record<BrotErrorName, Said>> = {
  EntriesClosed: ["Entries are closed.", "This pot no longer takes entries."],
  PotLocked: ["Entries are closed.", "This question locked when its measure became known."],
  PotNotOpen: ["This pot is not taking entries.", "It may be closed or decided already."],
  AnswerOutOfRange: ["This pot has no such answer.", "Pick one of the answers listed."],
  // Sprint 52 [PROP]: the typed guess's two refusals a join meets (the page says the grid before it is asked).
  GuessOffGrid: ["That guess is not on the grid.", "Pick a value from the grid's range, in its steps."],
  GuessAlreadySet: ["You already have a guess here.", "You can add money to it, not change it."],
  BelowCampaignMinEntry: ["That is below the smallest entry.", "Enter a little more."],
  ReturnBelowMinimum: ["The pot moved while this was prepared.", "Review again: the amount you would receive changed."],
  JoinWhilePaused: ["New entries are paused.", "Entries come back when the pause ends."],
  OpenWhilePaused: ["New questions are paused.", "Openings come back when the pause ends."],
  // Sprint 54 [PROP], privacy M1: a house demonstration may name a third party's wallet, so the line no longer says only Brot's own keys.
  // Sprint 55 [PROP], privacy review M1: the ROLE, never a key beside a name. Was: "The wallets named for this demonstration cannot join."
  OperatorCannotJoin: ["A key that could move this result cannot join.", "Anyone else can join from their own wallet."],
  FormatNotOpen: ["This kind of question is not open now.", "The team opens each one with a switch."],
  FormatsSectionUnset: ["This kind of question is not open now.", "The team opens each one with a switch."],
  SourceNotPublic: ["This kind of value is not open to every wallet yet.", "The team opens each one with a switch."],
  DuplicateQuestion: ["This question is already open.", "Ask it another way, or wait until it closes."],
  WindowOutOfRange: ["This end is too soon or too far.", "Pick another number of days."],
  ScheduleOutOfRange: ["This end is too soon or too far.", "Pick another number of days."],
  CakeContentInvalid: [
    "The program does not take this question as written.",
    "Check the prices, the bounds and the end.",
  ],
  AnswerImpossibleAtBirth: [
    "A bound is too far from the price now.",
    "Move the bounds nearer, within ten times the price.",
  ],
  DegenerateQuestion: ["This question has one possible answer.", "Change it so each answer can win."],
  FeedNotOnList: ["This price is not on the list.", "Pick one of the listed prices."],
  PriceStale: ["The price could not be read well enough now.", "Try again in a moment."],
  PriceNonPositive: ["The price could not be read well enough now.", "Try again in a moment."],
  PriceConfidenceTooWide: ["The price could not be read well enough now.", "Try again in a moment."],
};

/** Rule 3's six refusals (Sprint 57's fix round): a role key never joins or takes a ticket, one per key class. */
const ROLE_KEY_REFUSALS: readonly string[] = [
  "AdminCannotJoin",
  "PendingAdminCannotJoin",
  "TeamKeyCannotJoin",
  "CreditsAuthorityCannotJoin",
  "HouseOpenerCannotJoin",
  "VoucherAuthorityCannotJoin",
];

/**
 * A refusal in the page's words: its own line and tip; for a role key, the program's own message for its class, which names the role and
 * never a key, split at its two sentences; or the preparation's short line when none is written. [PROP]
 */
export const refusalSaid = (name: string): Said => {
  const listed = POT_REFUSALS[name as BrotErrorName];
  if (listed) return listed;
  const message = ROLE_KEY_REFUSALS.includes(name) ? errorMessage(BROT_ERROR_CODES[name as BrotErrorName]) : undefined;
  const cut = message?.indexOf(". ") ?? -1;
  return message && cut > 0 ? [message.slice(0, cut + 1), message.slice(cut + 2)] : POT_FAILED.prepared;
};

/** A notice's single string. */
export const saidText = (said: Said): string => `${said[0]} ${said[1]}`;

export const POT_LISTS = {
  open: "Questions with several answers",
  recent: "Answered recently",
  mine: "Your questions with several answers",
  wins: "Your wins in questions with several answers",
  /** [PROP, Sprint 51's fix round] Past the bounds of one visit (300 open and 500 closed questions) older rows are left out. */
  older: "Older rows are not shown.",
} as const;

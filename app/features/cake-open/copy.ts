/**
 * Purpose: the words of kind 19's creation box (QUESTION-FORMATS-SPEC 1.0.4 section 14; Sprint 47's open item 3): its
 *          head, the five shapes of the closed list, each field, what a draft still lacks and `cake_create`'s and the
 *          opening's refusals, each as one short line and a short tip (Ronaldo, 2026-11-24), naming no cause. English
 *          only (FD 2026-11-24). Accepted as built [FD 2026-11-24: "ok para head to head e above or below, e para o
 *          restante sigo sua recomendacao"], with the kind named by its format ("Head to head", "Above or below") and
 *          the fix round's [PROP]s marked below; shown only while the config's bit 19 is on, on devnet. The question's
 *          sentence, its period and the manipulable line are kind 19's own (../cake/copy.ts, section 14). Its two
 *          answers are never called YES or NO here.
 * Version: 0.2.0 (Sprint 48's fix round: the kind's names, the address and limits notices, the earliest end, the
 *          retry, the public-source refusal; 0.1.0)
 * Sprint:  48 (lane qw)
 */
import type { BrotErrorName } from "@brot/sdk/read";

import type { CakeShape, DraftGap } from "./question";

/** A notice: one short line and its tip. */
export type Said = readonly [line: string, tip: string];

export const CAKE_OPEN = {
  /** [PROP] The box's title and lede by both formats' names [FD 2026-11-24]. */
  title: "Open a Head to head or an Above or below campaign",
  lede: "Head to head or Above or below, read from a Cake: say what it compares and when it ends.",
  ledeTip:
    "The campaign and its Cake are opened together in one transaction. The program records the values at the start and at the end, and the campaign pays the answer they give.",
  shapeLegend: "What it compares",
  shapes: {
    "price-duel": "Two prices: which rises more, in %",
    "rate-duel": "Two stake pools: whose SOL per token rises more, in %",
    "size-duel": "Stake pools: which side gains more SOL",
    "rate-line": "A stake pool's SOL per token: Above or Below a change",
    "size-line": "Stake pools' SOL: Above or Below a gain",
  } satisfies Record<CakeShape, string>,
  sideA: "First answer",
  sideB: "Second answer",
  pools: "Stake pools",
  poolsTip:
    "One stake pool address per line. The names listed are suggestions; any stake pool updated this epoch or the last can be read.",
  lineRate: "Change in SOL per token, in %",
  lineSize: "SOL gained",
  lineTip: "Above wins at or over this line, Below under it.",
  days: "Ends in, days",
  ends: (date: string) => `Ends ${date}`,
  poolDaysTip: "A stake pool question needs at least three epoch turns before it ends: about four days on devnet.",
  /** [PROP] Spec section 6.3: the site shows a pool question's earliest end. */
  earliest: (date: string) => `The earliest end for a stake pool question: ${date}.`,
  review: "Review and sign",
  preparing: "Checking with the program…",
  sign: "Sign in wallet",
  back: "Back",
  /** [PROP] The timing step's way out. */
  tryAgain: "Try again",
  debit: (total: string) => `This campaign's opening takes at most ${total} from your wallet, rents included.`,
  debitTip: "The rents of the campaign and its Cake come back when the campaign closes.",
  connect: "Connect a wallet to open this campaign.",
  timing: ["Try again in a minute.", "This opening could land after its question's time moves on."] as Said,
} as const;

/** What a draft lacks, by field. */
export const GAPS: Record<DraftGap, Said> = {
  sides: ["Name both answers' subjects.", "A duel compares two sides; a line reads one."],
  same: ["Each subject can be named once.", "Pick a different feed or pool for each place."],
  /** [PROP] The check is the address's form; the program reads the pool itself (`ReaderWrongOwner`). */
  pool: ["That is not a valid address.", "Paste each stake pool's address, one per line."],
  line: ["Type the line as a number.", "A change in % takes up to two decimals; SOL up to nine."],
  days: ["Type the days until it ends.", "A whole number of days, one or more."],
  limits: [
    "Too many subjects for this campaign.",
    "Prices take one feed a side; SOL per token one pool a side; SOL up to five pools a side, seven in all.",
  ],
};

/** `cake_create`'s and the opening's refusals the box can meet before review, each in words; any other says its name. */
export const CAKE_REFUSALS: Partial<Record<BrotErrorName, Said>> = {
  FormatNotOpen: ["This kind of question is not open now.", "The team opens each format with a switch."],
  FormatsSectionUnset: [
    "Head to head and Above or below campaigns are not open now.",
    "The program's settings for them are not set.",
  ],
  OpenWhilePaused: ["New campaigns are paused.", "Openings come back when the pause ends."],
  CakeContentInvalid: [
    "The program does not take this question as written.",
    "Check the subjects, the line and the end.",
  ],
  SubjectsNotComparable: ["Both sides must read the same kind of value.", "Pick two prices, or pools of one kind."],
  AnswerCertainAtBirth: ["This line decides the answer already.", "Move the line so either answer can still win."],
  WindowOutOfRange: [
    "This end is too soon or too far.",
    "Pick a later or nearer end; a pool question's end sets its epochs.",
  ],
  TooFewEpochTurns: ["Pick a later end.", "A stake pool question needs at least three epoch turns before it ends."],
  FeedNotOnList: ["This price is not recorded on devnet.", "Pick one of the listed prices."],
  MarketClosedAtBirth: ["This price is paused at the opening or at the end.", "Pick an end inside its hours."],
  OutsideMarketWindow: ["This price has no hours the program knows.", "Pick another price."],
  StakePoolNotUpdated: ["A pool was not updated this epoch or the last.", "Pick a pool that is kept up to date."],
  ReaderWrongOwner: ["An address is not a stake pool.", "Paste a stake pool's address."],
  ClockScheduleUnknown: ["The network's pace could not be read.", "Check again in a moment."],
  /** [PROP] The opening's public bits (red team M2). */
  SourceNotPublic: ["This kind of value is not open to every wallet yet.", "The team opens each one with a switch."],
};

export const refusalSaid = (name: BrotErrorName): Said =>
  CAKE_REFUSALS[name] ?? [`The program refuses this campaign (${name}).`, "Change the question and check again."];

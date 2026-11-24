/**
 * Purpose: the words of a kind 19 campaign's pages (QUESTION-FORMATS-SPEC 1.0.3 section 14): section 14's own, verbatim
 *          from the SDK's `SITE_WORDS` (the two labels, the Cake, the measured period, the elapsed time, the house demo),
 *          and this lane's proposals [PROP] for what section 14 leaves to the page: the kind's name, each question's
 *          sentence, its rules in full and in one line, the Cake's line, a void's lines, and the cancel line. English
 *          only (FD 2026-11-24). Shown only on a kind 19 campaign, which the program opens only while bit 19 is on.
 * Version: 0.1.0
 * Sprint:  47 (lane qw: the Cake and kind 19)
 */
import { formatSol, SITE_WORDS, VoidReason } from "@brot/sdk/read";

const pct = (bps: bigint) => `${(Number(bps) / 100).toFixed(2)}%`;

export const CAKE_COPY = {
  /** [PROP] The kind's name on its chip and tile. */
  kind: "Two answers",
  kindLong: "Two answers, read from a Cake",
  tile: "2",
  /** [PROP] A Cake the site cannot read names its answers neutrally, never YES and NO. */
  neutral: { yes: "First answer", no: "Second answer" },
  unread: "A two-answer question",
  unknownFeed: "an unlisted feed",
  /** [PROP] The question's sentence; the period is shown beside it. */
  duelPrice: (a: string, b: string, lower: boolean) => `${a} ${lower ? "changes less" : "rises more"} than ${b}, in %`,
  duelYield: (a: string, b: string, lower: boolean) =>
    `${a}'s SOL per token ${lower ? "grows less" : "grows more"} than ${b}'s, in %`,
  duelSize: (a: string, b: string, lower: boolean) => `${a} ${lower ? "grows less" : "grows more"} than ${b}, in SOL`,
  lineYield: (pools: string, line: bigint) =>
    `${pools}'s SOL per token, its change: ${SITE_WORDS.above.en} or ${SITE_WORDS.below.en} ${pct(line)}`,
  lineSize: (pools: string, line: bigint) =>
    `${pools}'s growth: ${SITE_WORDS.above.en} or ${SITE_WORDS.below.en} ${formatSol(line)} SOL`,
  /** Section 14: "From the opening (date, time) to <date>". */
  period: (opening: string, deadline: string) => `From the opening (${opening}) to ${deadline}`,
  /** [PROP] The Cake's line under the question: section 14's name, and what it is. */
  cake: (address: string) => `${SITE_WORDS.cake.en} ${address}: the record of what this question reads and its answer.`,
  /** Section 14, verbatim. */
  demo: SITE_WORDS.houseDemo.en,
  /** [PROP] The creator notice's lead on kind 19: who moves the number is the Cake's source's (the manipulable line). */
  creator: "Whoever opened this campaign may have an entry on either answer.",
  /** [PROP] The rules in full, by format. */
  ruleDuel: (yes: string, no: string) =>
    `${yes} if its change from the opening to the deadline, in %, beats ${no}'s; ${no} otherwise, a tie included. The start is each value at the opening's minute and the end at the deadline, both recorded in the Cake. If a value is not recorded in time, or a price feed changes its scale, the campaign is voided and every entry comes back.`,
  ruleLine: (yes: string, no: string) =>
    `${yes} if the change from the opening to the deadline is at or over the line; ${no} if under it. The start and the end are recorded in the Cake. If a value is not recorded in time, the campaign is voided and every entry comes back.`,
  /** [PROP] A stake pool question's epochs. */
  epochs: (from: bigint, to: bigint) => `Measured from epoch ${from} to epoch ${to}.`,
  /** [PROP] The rule in one line. */
  oneLine: (yes: string, no: string) => `${yes} or ${no}, by the change from the opening to the deadline`,
  /**
   * [PROP] Before a creator cancels an empty kind 19 campaign whose resolution would void as a house failure (spec
   * section 7.10: P-1 returns the opening fee on such a void; a cancel keeps it, `CreatorCancelled`).
   */
  cancelKeepsFee: "Resolving this campaign returns the opening fee; cancelling it does not.",
  cancelTipLabel: "About the opening fee",
  /** [PROP] The Cake's records from the read API (./cake-records.tsx), under the route's three rules. */
  records: {
    title: "The Cake's records",
    pending: "Not final yet.",
    final: (won: string) => `Final: ${won}.`,
    voided: (reason: string) => `Voided (${reason}): the values below are what was recorded, not a result.`,
    incomplete: "Incomplete: some of this Cake's records are not indexed yet.",
    start: "start",
    end: "end",
    none: "not recorded",
    late: "(published late)",
    scale: "(scale changed)",
  },
  cancelKeepsFeeTip: "Its Cake already shows a void that returns the opening fee with the prize once the campaign resolves.",
} as const;

/** What the page's rule tables read of a kind 19 campaign: its two answers' names, and whether it asks a line. */
export type CakeTerms = { answers?: { yes: string; no: string }; line?: boolean };

/** [PROP] The rule in full, by format. */
export const cakeRule = (a: CakeTerms): string => {
  const { yes, no } = a.answers ?? CAKE_COPY.neutral;
  return a.line ? CAKE_COPY.ruleLine(yes, no) : CAKE_COPY.ruleDuel(yes, no);
};

/** [PROP] The rule in one line. */
export const cakeCondition = (a: CakeTerms): string => {
  const { yes, no } = a.answers ?? CAKE_COPY.neutral;
  return CAKE_COPY.oneLine(yes, no);
};

/**
 * [PROP] Kind 19's own void lines, in place of the shared ones, which speak of an account read at a deadline: what
 * happened, no cause named (FD 2026-11-24). `ExponentChanged` keeps the shared line (section 14, confirmed).
 */
export const CAKE_VOID: Partial<Record<VoidReason, string>> = {
  [VoidReason.MissedWindow]: "A value this question needed was not recorded in time.",
  [VoidReason.StaleFeed]: "No price update came within a minute of a moment this question measures, so it can't be compared.",
  [VoidReason.UnreadableAccount]: "A value this question reads could not be compared.",
};

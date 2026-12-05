/**
 * Purpose: the words of a kind 19 campaign's pages (QUESTION-FORMATS-SPEC 1.0.3 section 14): section 14's own, verbatim
 *          from the SDK's `SITE_WORDS` (the two labels, the Cake, the measured period, the elapsed time, the house demo,
 *          "Join <answer>"), the catalogue's templates for the question (section 6.0), and this lane's proposals [PROP]
 *          for what section 14 leaves to the page: the kind's name, a pool question's sentence, its rules in full and in
 *          one line, the Cake's line, a void's lines, the entry close by epoch, and the cancel line. English only (FD
 *          2026-11-24). Shown only on a kind 19 campaign, which the program opens only while bit 19 is on.
 * Version: 0.3.0 (Sprint 48's fix round: the kind named by its format [FD 2026-11-24], "Head to head" and "Above or
 *          below", "A two-answer question" where the format is unknown [ORCH 2026-11-24]; a rate's empty pool at the
 *          start in the void sentence; 0.2.0, the fix round: rules and sentences by source, pools by epoch)
 * Sprint:  47 (lane qw: the Cake and kind 19); 48
 */
import { Format, FORMAT_TEMPLATES, SITE_WORDS, VoidReason } from "@brot/sdk/read";

/** A pool question's period: "from epoch E0 to epoch E1". */
const epochs = (e: Epochs) => `from epoch ${e.from} to epoch ${e.to}`;
/** A template's slots filled, its question mark left to the page. */
const fill = (template: string, slots: Record<string, string>) =>
  Object.entries(slots)
    .reduce((t, [k, v]) => t.replace(`{${k}}`, v), template)
    .replace(/\?$/, "");

export type Epochs = { from: bigint; to: bigint };
export type CakeSource = "price" | "rate" | "size";

export const CAKE_COPY = {
  /**
   * The kind's name on its chip and tile, by the Cake's format [FD 2026-11-24: "ok para head to head e above or
   * below"]: a duel (F3) "Head to head", a line (F2) "Above or below"; where the format is unknown (a list without a
   * Cake route), "A two-answer question" [ORCH 2026-11-24].
   */
  kind: "A two-answer question",
  kindOf: (format: number | string | null | undefined): string =>
    format === Format.Duel || format === "Duel"
      ? "Head to head"
      : format === Format.OverUnder || format === "OverUnder"
        ? "Above or below"
        : "A two-answer question",
  kindLong: "A two-answer question, read from a Cake",
  tile: "2",
  /** [PROP] A Cake the site cannot read names its answers neutrally, never YES and NO. */
  neutral: { yes: "First answer", no: "Second answer" },
  unread: "A two-answer question",
  unknownFeed: "an unlisted feed",
  /** Section 6.0: the catalogue's F3 template, its date the deadline's. */
  duelPrice: (a: string, b: string, date: string) => fill(FORMAT_TEMPLATES.F3.en, { a, b, date }),
  /** [PROP] F3 on pools, by epoch (the template's period is the opening's; a pool's is its two epochs). */
  duelYield: (a: string, b: string, e: Epochs) => `Does ${a}'s SOL per token rise more than ${b}'s, in %, ${epochs(e)}`,
  duelSize: (a: string, b: string, e: Epochs) => `Does ${a} gain more SOL than ${b} ${epochs(e)}`,
  /** Section 6.0: the catalogue's F2 template, its period a pool's two epochs [PROP], its line in its unit. */
  lineYield: (pools: string, line: string, e: Epochs) =>
    fill(FORMAT_TEMPLATES.F2.en.replace("from the opening to {date}", epochs(e)), {
      subject: `${pools}'s SOL per token`,
      line,
    }),
  lineSize: (pools: string, line: string, e: Epochs) =>
    fill(FORMAT_TEMPLATES.F2.en.replace("from the opening to {date}", epochs(e)), {
      subject: `the SOL ${pools} gains`,
      line,
    }),
  /** Section 14: "From the opening (date, time) to <date>". */
  period: (opening: string, deadline: string) => `From the opening (${opening}) to ${deadline}`,
  /** [PROP] A pool question's period. */
  periodEpochs: (e: Epochs) => `From epoch ${e.from} to epoch ${e.to}`,
  /** [PROP] The Cake's line under the question: section 14's name, and what it is. */
  cake: (address: string) => `${SITE_WORDS.cake.en} ${address}: the record of what this question reads and its answer.`,
  /** [PROP] The proof panel's result line on kind 19: never the winners' bits as a value. */
  answered: (name: string) => `The Cake's answer: ${name}`,
  /** [PROP] When a kind 19 question's values are recorded (the home page's proof line). */
  recordedAt: (e?: Epochs) =>
    e ? `Recorded in its Cake in epoch ${e.from} and in epoch ${e.to}.` : "Recorded in its Cake at the opening and at the deadline.",
  /** [PROP] A pool question's earlier entry close (spec section 3.4), beside the entry-close time. */
  orEpoch: (epoch: bigint) => `or at the start of epoch ${epoch}, if that comes first`,
  closeEpochLabel: "Entries close earlier",
  closeEpoch: (epoch: bigint) => `at the start of epoch ${epoch}`,
  /** [PROP] The state card once a pool question's lock has closed its entries. */
  closedEpoch: (epoch: bigint) => `Epoch ${epoch} has started, so entries are closed.`,
  /** Section 14, verbatim. */
  demo: SITE_WORDS.houseDemo.en,
  /** [PROP] The creator notice's lead on kind 19 (none on a house demonstration, whose opener cannot join). */
  creator: "Whoever opened this campaign may have an entry on either answer.",
  /**
   * [PROP] Before a creator cancels an empty kind 19 campaign whose resolution would void as a house failure (spec
   * section 7.10: P-1 returns the opening fee on such a void; a cancel keeps it, `CreatorCancelled`).
   */
  cancelKeepsFee: "Resolving this campaign returns the opening fee; cancelling it does not.",
  cancelTipLabel: "About the opening fee",
  cancelKeepsFeeTip: "Its Cake already shows a void that returns the opening fee with the prize once the campaign resolves.",
  /** [PROP] The Cake's records from the read API (./cake-records.tsx), under the route's three rules. */
  records: {
    title: "The Cake's records",
    pending: "Not final yet.",
    final: (won: string) => `Final: ${won}.`,
    voided: (why: string) => `Voided.${why ? ` ${why}` : ""} The values below are what was recorded, not a result.`,
    incomplete: "Incomplete: some of this Cake's records are not indexed yet.",
    start: "start",
    end: "end",
    none: "not recorded",
    notIndexed: "not indexed yet",
    late: "(published late)",
    scale: "(scale changed)",
  },
} as const;

/** What the page's rule tables read of a kind 19 campaign: its answers' names, its format, source, epochs and line. */
export type CakeTerms = {
  answers?: { yes: string; no: string };
  line?: boolean;
  source?: CakeSource;
  epochs?: Epochs;
  /** F2's line in its unit ("+1.25%", "12 SOL"). */
  lineText?: string;
};

const periodOf = (a: CakeTerms) => (a.epochs ? epochs(a.epochs) : "from the opening to the deadline");
const endsOf = (a: CakeTerms) =>
  a.epochs
    ? `The start is each value read in epoch ${a.epochs.from} and the end in epoch ${a.epochs.to}, both recorded in the Cake.`
    : "The start is each price at the opening's minute and the end at the deadline, both recorded in the Cake.";
const voidOf = (a: CakeTerms) =>
  a.epochs
    ? `If a value is not recorded in its epoch${a.source === "rate" ? ", or a pool has no tokens at the start" : ""}, the campaign is voided and every entry comes back.`
    : "If a value is not recorded in time, or a price feed changes its scale, the campaign is voided and every entry comes back.";

/** [PROP] Who wins, by format and source: the first clause of the rule and the whole of the one-line rule. */
function winsIf(a: CakeTerms): string {
  const { yes, no } = a.answers ?? CAKE_COPY.neutral;
  const p = periodOf(a);
  const line = a.lineText ?? "the line";
  if (a.line && a.source === "size") return `${yes} if the pools gain ${line} or more, ${p}; ${no} if less`;
  if (a.line) return `${yes} if the SOL per token changes by ${line} or more, ${p}; ${no} if less`;
  if (a.source === "size") return `${yes} if it gains more SOL than ${no}, ${p}; ${no} otherwise, a tie included`;
  if (a.source === "rate")
    return `${yes} if its SOL per token rises more than ${no}'s, in %, ${p}; ${no} otherwise, a tie included`;
  return `${yes} if it rises more than ${no}, in %, ${p}; ${no} otherwise, a tie included`;
}

/** [PROP] The rule in full. */
export const cakeRule = (a: CakeTerms): string => `${winsIf(a)}. ${endsOf(a)} ${voidOf(a)}`;

/** [PROP] The rule in one line: who wins. */
export const cakeCondition = (a: CakeTerms): string => winsIf(a);

/**
 * [PROP] Kind 19's own void lines, in place of the shared ones, which speak of an account read at a deadline: what
 * happened, no cause named (FD 2026-11-24). `ExponentChanged` keeps the shared line (section 14, confirmed).
 */
export const CAKE_VOID: Partial<Record<VoidReason, string>> = {
  [VoidReason.MissedWindow]: "A value this question needed was not recorded, or the question was not resolved, in time.",
  [VoidReason.StaleFeed]: "No price update came within a minute of a moment this question measures, so it can't be compared.",
  [VoidReason.UnreadableAccount]: "A value this question reads could not be compared.",
};

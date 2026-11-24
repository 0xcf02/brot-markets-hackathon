/**
 * Purpose: what a closed campaign's page says (2026-11-12), written from the indexer's closed-campaigns item and
 *          nothing else: the result (YES, NO or Voided) and, for a void, the public reason (the live page's own words,
 *          BR-45), the pot by side with the prize and the added prizes, how many entered, what was paid out in all and
 *          to bakers, and the four dates (opened, entries closed, deadline, closed). Amounts in the campaign's
 *          currency. Pure, so the words are tested without a browser. Since 2026-11-13 a YES or NO the program
 *          settled as a refund (one side only, or nobody entered) is "Refunded" with the live page's rule, not "Paid".
 * Version: 0.2.2 (Sprint 48: kind 19's result by its Cake route's names; 0.2.1, Sprint 46's fix round: the void's
 *          reason by the campaign's kind)
 * Sprint:  11 (site: campaign page and entry); 12; the closed campaigns' history; 46; 48
 */
import { VoidReason } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { KIND_NAME } from "../campaigns/readings";
import { figure, moneyOfApi, type Money } from "../usdc/money";
import { voidReasonOf } from "./copy-clock-stake";
import { STATES, VOID_REASON } from "./copy-states";
import { utc } from "./format";
import { kindAnswers, type AnswerNames } from "@/features/cake/view";

export const CLOSED = {
  result: "Result",
  title: "Result and payouts",
  settled: "Every payout went out and the program closed this campaign's account. What happened stays on-chain.",
  paidOut: "Paid out",
  /** A YES or NO settled as a refund (2026-11-13): the money went back, it was not won. */
  paidBack: "Paid back",
  paidTo: (bakers: string, money: Money) => `of which ${bakers} ${money} to bakers`,
  noPayout: "Nothing was paid out: nobody entered.",
  datesTitle: "Dates",
  opened: "Opened",
  entriesClosed: "Entries closed",
  deadline: "Deadline",
  closed: "Closed",
  unknownDate: "—",
  reused: "This id was used for more than one campaign",
  reusedNote: "Each is its own campaign, with its own pot and result. This page shows one:",
  here: "this page",
  other: (n: number, state: string, at: string) => `Campaign ${n} · ${state} · closed ${at}`,
  historyFailed: "This campaign's history could not be read right now.",
} as const;

/**
 * A closed campaign's result word: kind 19's by its Cake route's names when given (Sprint 48), else the neutral pair,
 * its Cake being released (red team H1).
 */
const outcomeOf = (outcome: ClosedCampaign["outcome"], kind: string, names?: AnswerNames | null): string =>
  outcome === "Void" ? "Voided" : (names ?? kindAnswers(kind))[outcome === "Yes" ? "yes" : "no"];

/**
 * A void's public reason in the live page's words; `null` for a YES or NO, or a reason this site does not know. Since
 * Sprint 46's fix round by the campaign's kind (the API's name), so kinds 9 and 10 carry their own `MissedWindow`.
 */
export function voidWhy(reason: string | null, kind?: string): string | null {
  if (reason === null) return null;
  const code = (VoidReason as unknown as Record<string, number | undefined>)[reason];
  if (code === undefined) return null;
  return kind === undefined ? (VOID_REASON[code as VoidReason] ?? null) : voidReasonOf(KIND_NAME[kind] ?? kind, code);
}

const big = (value: string) => BigInt(value);

/** The chip of a closed campaign: a YES or NO the program settled as a refund is "refunded" (2026-11-13), never "paid". */
export const closedChip = (i: Pick<ClosedCampaign, "state" | "settle_mode">): "paid" | "refunded" | "void" =>
  i.state === "paid" && (i.settle_mode === "OneSided" || i.settle_mode === "Refund") ? "refunded" : i.state;

/**
 * How a refund went, in the live page's words (state-panel.tsx): a one-sided pot's rule, or a pot nobody entered, and
 * the prize's way back with the opening fee Brot keeps when the opening was paid. Empty for a split or a void.
 */
function refundRule(i: ClosedCampaign): string[] {
  if (closedChip(i) !== "refunded") return [];
  const paidOpening = big(i.prize_lamports) > 0n;
  if (i.settle_mode === "Refund") {
    // With nothing paid out, the page's own line already says nobody entered.
    return [...(big(i.paid_total) > 0n ? [STATES.empty] : []), ...(paidOpening ? [STATES.emptyPaid] : [])];
  }
  return [STATES.oneSided(i.one_sided_fee_bps), ...(paidOpening ? [STATES.prizeBack, STATES.feeKeptOneSided] : [])];
}
const at = (value: string | null) => (value === null ? CLOSED.unknownDate : utc(big(value)));

export type ClosedFacts = {
  money: Money;
  chip: "paid" | "refunded" | "void";
  /** "YES", "NO" or "Voided"; on kind 19 its answers' names. */
  result: string;
  why: string | null;
  /** A refund's rule in the live page's words; empty for a split or a void. */
  rule: readonly string[];
  /** The payout row's label: "Paid out", or "Paid back" for a refund. */
  paidLabel: string;
  yes: string;
  no: string;
  /** The opening's prize and the added prizes' pot parts, `null` when none. */
  prize: string | null;
  sponsor: string | null;
  pot: string;
  entries: number;
  paid: string;
  paidBakers: string;
  dates: readonly (readonly [label: string, value: string])[];
};

/** The page's numbers and words for one closed campaign; `names`, a kind 19 campaign's from its Cake route. */
export function closedFacts(i: ClosedCampaign, names?: AnswerNames | null): ClosedFacts {
  const money = moneyOfApi(i.currency);
  const f = (value: bigint) => figure(value, money);
  const [yes, no, prize, sponsor] = [
    big(i.pool_yes),
    big(i.pool_no),
    big(i.prize_lamports),
    big(i.sponsor_prize_lamports),
  ];
  return {
    money,
    chip: closedChip(i),
    result: outcomeOf(i.outcome, i.kind, names),
    why: i.outcome === "Void" ? voidWhy(i.void_reason, i.kind) : null,
    rule: refundRule(i),
    paidLabel: closedChip(i) === "refunded" ? CLOSED.paidBack : CLOSED.paidOut,
    yes: f(yes),
    no: f(no),
    prize: prize > 0n ? f(prize) : null,
    sponsor: sponsor > 0n ? f(sponsor) : null,
    pot: f(yes + no + prize + sponsor),
    entries: i.entries_count,
    paid: f(big(i.paid_total)),
    paidBakers: f(big(i.paid_bakers)),
    dates: [
      [CLOSED.opened, at(i.opens_at)],
      [CLOSED.entriesClosed, at(i.entries_close_at)],
      [CLOSED.deadline, at(i.deadline_at)],
      [CLOSED.closed, at(i.closed_at)],
    ],
  };
}

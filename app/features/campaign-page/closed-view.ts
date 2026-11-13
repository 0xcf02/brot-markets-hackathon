/**
 * Purpose: what a closed campaign's page says (2026-11-12), written from the indexer's closed-campaigns item and
 *          nothing else: the result (YES, NO or Voided) and, for a void, the public reason (the live page's own words,
 *          BR-45), the pot by side with the prize and the added prizes, how many entered, what was paid out in all and
 *          to bakers, and the four dates (opened, entries closed, deadline, closed). Amounts in the campaign's
 *          currency. Pure, so the words are tested without a browser.
 * Version: 0.1.0
 * Sprint:  11 (site: campaign page and entry); 12; the closed campaigns' history
 */
import { VoidReason } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { figure, moneyOfApi, type Money } from "../usdc/money";
import { VOID_REASON } from "./copy-states";
import { utc } from "./format";

export const CLOSED = {
  result: "Result",
  title: "Result and payouts",
  settled: "Every payout went out and the program closed this campaign's account. What happened stays on-chain.",
  paidOut: "Paid out",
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

const OUTCOME: Record<ClosedCampaign["outcome"], "YES" | "NO" | "Voided"> = { Yes: "YES", No: "NO", Void: "Voided" };

/** A void's public reason in the live page's words; `null` for a YES or NO, or a reason this site does not know. */
export function voidWhy(reason: string | null): string | null {
  if (reason === null) return null;
  const code = (VoidReason as unknown as Record<string, number | undefined>)[reason];
  return code === undefined ? null : (VOID_REASON[code as VoidReason] ?? null);
}

const big = (value: string) => BigInt(value);
const at = (value: string | null) => (value === null ? CLOSED.unknownDate : utc(big(value)));

export type ClosedFacts = {
  money: Money;
  result: "YES" | "NO" | "Voided";
  why: string | null;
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

/** The page's numbers and words for one closed campaign. */
export function closedFacts(i: ClosedCampaign): ClosedFacts {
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
    result: OUTCOME[i.outcome],
    why: i.outcome === "Void" ? voidWhy(i.void_reason) : null,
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

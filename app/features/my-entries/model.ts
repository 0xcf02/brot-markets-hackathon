/**
 * Purpose: the rows of "my entries" (Sprint 12 DoD), as pure values: one per campaign the wallet entered or opened,
 *          with its sides and amounts, its public state (the SDK's, against chain time), what the entry returns (an
 *          estimate while it can move, the exact amount once final), what it received (from the wallet's settlement
 *          events only), and, for the campaign's creator, the 1% and any prize or opening fee returned. The same
 *          rules as the campaign page (campaign-page/states.ts), so both screens say the same thing. Each row keeps its
 *          sentence's fields, so the screen names a graduation curve by its ticker once read (curve-names.tsx), and
 *          the campaign's pot as its account holds it, and for its creator what opening cost and the next moment a
 *          live campaign waits for (clock.ts), for "My campaigns" (features/my-campaigns).
 *          Since Sprint 34 the sides carry the part a voucher paid; a closed row's currency comes from the history (F1c).
 *          Since 2026-11-14 a finished row carries its answer, a closed one its sentence, id, chip and pot from the
 *          indexer (closed-rows.ts), and each row the time of the wallet's latest event in it, for the dashboard.
 * Version: 0.3.5 (2026-11-14: the answer, the closed campaign's facts, the latest event; 0.3.4, Sprint 43: a graduation row's token; 0.3.3, USDC on devnet: a closed USDC row in USDC; 0.3.2,
 *          Sprint 34: the voucher's part; 0.3.1, the team flag against the config's team; 0.3.0, the opening's cost
 *          and the countdown; 0.2.0, the pot and the team flag)
 * Sprint:  12 (site: my entries and campaign states); the sixth kind's site; 23; 34; 43
 */
import { bytesToHex, Currency, Direction, openedByTeam, Outcome, ReaderKind, type DecodedEvent } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";
import { isHouseDemo } from "../victory/house-demo";
import { moneyOf, type Money } from "../usdc/money";

import { sentenceOf, type SentenceInput } from "../campaigns/sentence";
import type { TokenRef } from "../tokens/token-ref";
import { stateChip, type ChipState } from "../campaign-page/format";
import { openerViewOf, pageStateOf, yourPayoutOf, type OpenerView, type YourPayout } from "../campaign-page/states";
import { clockOf, type Clock } from "./clock";
import type { CampaignRead, MyEntriesData } from "./load";
import { lastByCampaign, pickOpening, withClosed, type Ended } from "./closed-rows";
import { NOTHING, putBy, receivedBy, type Put, type Received } from "./received";
import { perCurrency } from "./totals";

export { perCurrency } from "./totals";

export type Row = {
  campaign: string;
  /** Sprint 37b: the campaign's currency, every amount of the row in it (SOL when left out). */
  money?: Money;
  /** The u64 id for the campaign page's link; `null` when the account is closed and no opening event was read. */
  id: string | null;
  title: string;
  /** The fields `title` is written from, so the screen can name a graduation curve once it is read. */
  sentence: SentenceInput | null;
  /** Sprint 43: a graduation row's token (icon, ticker, mint), set by the screen once its pool is read. */
  token?: TokenRef | null;
  /** The chip, or `closedAccount` once the program closed the campaign after every payout. */
  state: ChipState | "closedAccount";
  sides: Put;
  payout: YourPayout;
  received: Received;
  /** The creator's 1% and the opener's returns; `null` unless this wallet opened the campaign and it is final. */
  opener: OpenerView | null;
  isCreator: boolean;
  /** Each side's entries, the prize and the creator share's rate, as the account holds them; `null` once closed. */
  pot: Pot | null;
  /**
   * Opened by the team: a house opening, or a creator on the config's team (a team key's paid opening included, with
   * no creator share).
   */
  team: boolean;
  /** What opening cost this wallet and when (the opening's block time, else the account's `opensAt`); creator only. */
  opening: { paid: bigint; at: bigint | null } | null;
  /** The next moment a live campaign waits for, by chain time; `null` when none is ahead. */
  clock: Clock | null;
  /** Something is still owed to this wallet here (a payout waiting, a reserve to receive). */
  pending: boolean;
  /** A finished campaign's answer (Result final, Paid, Refunded, Void, or closed); `null` before. */
  answer?: "Yes" | "No" | "Void" | null;
  /** A closed campaign's chip and pot, as the indexer holds them (closed-rows.ts). */
  ended?: Ended;
  /** Sprint 49: a closed kind 19 row's answers by name, from the indexer's `cake`; absent, the neutral pair. */
  answers?: { yes: string; no: string };
  /** Sprint 49: a closed row's `house_demo` as the indexer gave it (null: it cannot tell); absent on a live row. */
  houseDemo?: boolean | null;
  /** Sprint 54: a house opening of kinds 9 to 18, from the account's (or the closed item's) `origin` and `kind`; a demonstration whatever `houseDemo` says. */
  houseKind?: boolean;
  /** When the wallet's latest event in this campaign landed (seconds), for the dashboard's "Latest". */
  at?: bigint | null;
};

export type Pot = { yes: bigint; no: bigint; prize: bigint; shareBps: number };

/** `now` is the chain's Unix time at the read (A-7), for countdowns and the periods of "My campaigns". */
/** `received` and `waiting` are SOL's alone; a USDC campaign's are `usdc`'s, never summed with them (37b, FD 2026-10-31). */
export type Summary = {
  rows: Row[];
  received: bigint;
  waiting: bigint;
  usdc: { received: bigint; waiting: bigint };
  now: bigint;
};

type Opened = Extract<DecodedEvent, { name: "CampaignOpened" }>;

/** The sentence's fields, from the campaign or its opening event; `null` when neither was read. */
function sentenceInputOf(read: CampaignRead, opened: Opened | undefined): SentenceInput | null {
  const src = read.campaign ?? opened?.data;
  if (!src) return null;
  return {
    kind: ReaderKind[src.kind],
    direction: Direction[src.direction],
    feedIdHex: bytesToHex(src.feedId),
    target: src.target.toString(),
    priceExponent: src.priceExponent,
    metricAccount: src.metricAccount,
    epoch: src.epoch.toString(),
  };
}

const titleOf = (address: string, sentence: SentenceInput | null): string =>
  sentence ? sentenceOf(sentence) : `Campaign ${address.slice(0, 4)}…${address.slice(-4)}`;

function rowOf(
  read: CampaignRead,
  wallet: string,
  events: DecodedEvent[],
  chainTime: MyEntriesData["chain"],
  paidAtClose: ReadonlyMap<string, bigint>,
  team: readonly string[] = [],
  inUsdc = false,
): Row {
  const received = receivedBy(wallet, events, paidAtClose).byCampaign.get(read.address) ?? NOTHING;
  const put = putBy(wallet, events).get(read.address);
  const opened = events.find((e): e is Opened => e.name === "CampaignOpened" && e.data.campaign === read.address);
  const entry = read.entry && read.entry.amountYes + read.entry.amountNo > 0n ? read.entry : null;
  // The voucher's part of the sides, from the account while it is open, else from the joins' events (received.ts).
  const voucher = entry ? entry.voucherYes + entry.voucherNo : 0n;
  const fromEntry = entry ? { yes: entry.amountYes, no: entry.amountNo, ...(voucher > 0n ? { voucher } : {}) } : null;
  const sides = fromEntry ?? put ?? { yes: 0n, no: 0n };
  const c = read.campaign;
  const isCreator = (c?.creator ?? opened?.data.creator) === wallet;
  const sentence = sentenceInputOf(read, opened);
  // The row's currency (37b); once closed, a baker's history alone says it (F1c: usdc-in-tx.ts).
  const money = moneyOf(c?.currency ?? opened?.data.currency ?? (inUsdc ? Currency.Usdc : Currency.Sol));
  const base = {
    campaign: read.address,
    title: titleOf(read.address, sentence),
    sentence,
    sides,
    received,
    isCreator,
    money,
  };
  if (!c || !read.view) {
    const payout: YourPayout = received.entrySettled
      ? { kind: "received", amount: received.asBaker }
      : put
        ? { kind: "settledUnread" }
        : { kind: "none" };
    return {
      ...base,
      id: opened ? opened.data.id.toString() : null,
      state: "closedAccount",
      payout,
      opener: null,
      pot: null,
      team: false,
      opening: isCreator && opened ? { paid: opened.data.openingPaidLamports, at: opened.blockTime } : null,
      clock: null,
      pending: false,
    };
  }
  const state = pageStateOf(c, read.view, chainTime);
  const chip = stateChip(read.view, c.settleMode);
  const payout = yourPayoutOf({
    campaign: c,
    state,
    mine: entry,
    settled: received.entrySettled ? received.asBaker : null,
    entered: put !== undefined,
  });
  const opener = isCreator ? openerViewOf(c) : null;
  const ownerOwed =
    opener !== null &&
    (opener.share.status === "due" ||
      opener.share.status === "reserved" ||
      (!opener.prizeSent && opener.prizeBack > 0n));
  return {
    ...base,
    id: c.id.toString(),
    state: chip,
    payout,
    opener,
    houseKind: isHouseDemo(c),
    pot: { yes: c.poolYes, no: c.poolNo, prize: c.prizeLamports, shareBps: c.creatorShareBps },
    team: openedByTeam(c, team),
    opening: isCreator ? { paid: c.openingPaidLamports, at: opened?.blockTime ?? c.opensAt } : null,
    clock: clockOf(c, chip, chainTime.unixTimestamp),
    answer: FINISHED.includes(chip) && c.outcome !== Outcome.Unresolved ? ANSWER[c.outcome] : null,
    pending: payout.kind === "owed" || ownerOwed,
  };
}

const FINISHED: readonly ChipState[] = ["final", "paid", "refunded", "void"];
const ANSWER = { [Outcome.Yes]: "Yes", [Outcome.No]: "No", [Outcome.Void]: "Void" } as const;

/**
 * The wallet's rows, owed first, then live, then finished, with the totals received and waiting; `usdc`: the
 * history's (F1c); `closed`: each closed address's campaigns from the indexer (closed-rows.ts), when read.
 */
export function myEntries(
  wallet: string,
  data: MyEntriesData,
  events: DecodedEvent[],
  paidAtClose: ReadonlyMap<string, bigint> = new Map(),
  usdcCampaigns: readonly string[] = [],
  closed: ReadonlyMap<string, readonly ClosedCampaign[]> = new Map(),
): Summary {
  const involved = new Set(events.map((e) => (e.data as { campaign?: string }).campaign).filter(Boolean) as string[]);
  const inUsdc = new Set(usdcCampaigns);
  const shells = data.campaigns
    .filter((r) => r.entry || involved.has(r.address) || r.campaign?.creator === wallet)
    .map((r) => rowOf(r, wallet, events, data.chain, paidAtClose, data.team, inUsdc.has(r.address)));
  const last = lastByCampaign(events);
  const rows = shells.map((row) => {
    const seen = last.get(row.campaign);
    const named = withClosed(row, pickOpening(closed.get(row.campaign) ?? [], seen?.slot ?? null));
    return { ...named, at: seen?.at ?? named.ended?.closedAt ?? null };
  });
  const order = (r: Row) =>
    r.pending
      ? 0
      : r.state === "open" || r.state === "closed" || r.state === "in_review" || r.state === "contested"
        ? 1
        : 2;
  rows.sort((a, b) => order(a) - order(b));
  const { sol, usdc } = perCurrency(rows, receivedBy(wallet, events, paidAtClose).byCampaign);
  return { rows, received: sol.received, waiting: sol.waiting, usdc, now: data.chain.unixTimestamp };
}

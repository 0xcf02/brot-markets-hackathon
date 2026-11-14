/**
 * Purpose: the dashboard of "My entries" (2026-11-14): a closed campaign's row named from the indexer (the founder's
 *          BONK/USD win, shown only as "Campaign GX3M…7zC7"), the opening a row means at a reused address, each row's
 *          place (live, waiting, paid to this wallet, refunded, or ended), counts that never single out an entry that
 *          won nothing, the orders by pot and by win within one currency, and the biggest win.
 *          Filter: `bun test app/features/my-entries/dashboard.test.ts`.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
import { describe, expect, test } from "bun:test";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { lastByCampaign, pickOpening, withClosed } from "./closed-rows";
import { arrangeRows, bestWinOf, countsOf, placeOf, potOf } from "./dashboard";
import type { Row } from "./model";
import { NOTHING } from "./received";

const SOL = 1_000_000_000n;

/** The BONK/USD campaign as devnet's indexer served it on 2026-11-14, two seconds after its close. */
const BONK: ClosedCampaign = {
  ...{ campaign: "GX3Mq8edPY8kLjXEZVqTyRPtk6B39TQRgGHdy6nM7zC7", opening: 1, id: "8801770342065791745" },
  ...{ state: "paid", kind: "PriceTouch", direction: "Above" },
  ...{ feed_id: "72b021217ca3fe68922a19aaf990109cb9d84e9ad004b4d2025ad6f529314419" },
  ...{ metric_account: "3nMpgBXnjBSDYupQQEVR7DZM65zkJCdKy1Up7nkqp99w", target: "27500", price_exponent: -10 },
  ...{ currency: "Sol", origin: "Paid", creator: "AJKXSj6GkGySDwMDgf6zugEaPsnymp2gXsLXHEjZTSYP" },
  ...{ creator_is_team: false, outcome: "No", void_reason: null, settle_mode: "Split", cancelled: false },
  ...{ pool_yes: "600000000", pool_no: "500000000", prize_lamports: "5502805991", sponsor_prize_lamports: "0" },
  ...{ entries_count: 2, paid_total: "6542805991", paid_bakers: "6531805991" },
  ...{ fee_bps: 1000, one_sided_fee_bps: 100, creator_share_bps: 100 },
  ...{ opens_at: "1794611001", entries_close_at: "1794612426", deadline_at: "1794612900" },
  ...{ review_ends_at: "1794624360", closed_at: "1794624374", closed_slot: "522039392" },
};

function row(campaign: string, change: Partial<Row> = {}): Row {
  return {
    ...{ campaign, id: campaign, title: `Campaign ${campaign}`, sentence: null, state: "open" },
    ...{ sides: { yes: 0n, no: SOL }, payout: { kind: "none" }, received: NOTHING, opener: null, isCreator: false },
    ...{ pot: { yes: SOL, no: SOL, prize: 0n, shareBps: 100 }, team: false, opening: null, clock: null },
    pending: false,
    ...change,
  };
}

const settled = (amount: bigint) => ({ ...NOTHING, asBaker: amount, entrySettled: true });
/** A closed row as the history alone leaves it: the address for a name, no pot. */
const gone = (campaign: string, change: Partial<Row> = {}) =>
  row(campaign, { state: "closedAccount", id: null, pot: null, ...change });

describe("my entries dashboard", () => {
  test("a closed campaign's row takes its sentence, id, chip, answer and pot from the indexer", () => {
    const before = gone(BONK.campaign, { sides: { yes: 0n, no: SOL / 2n }, received: settled(6_531_805_991n) });
    expect(before.title).toBe("Campaign " + BONK.campaign);
    const named = withClosed(before, BONK);
    expect(named.title).not.toStartWith("Campaign ");
    expect(named.title).toContain("BONK");
    expect(named).toMatchObject({ id: BONK.id, money: "SOL", state: "closedAccount" });
    expect(named.ended).toEqual({ chip: "paid", outcome: "No", pot: 6_602_805_991n, closedAt: 1_794_624_374n });
    expect(potOf(named)).toBe(6_602_805_991n);
    expect(placeOf(named)).toBe("paid");
    // A row whose account is still read is left as it is.
    const open = row("live");
    expect(withClosed(open, BONK)).toBe(open);
  });

  test("a refund or a void is Refunded, and a closed USDC campaign is counted in USDC", () => {
    const refund = { ...BONK, settle_mode: "OneSided" as const, currency: "Usdc" };
    const named = withClosed(gone(BONK.campaign, { received: settled(SOL) }), refund);
    expect(named.ended?.chip).toBe("refunded");
    expect(named.money).toBe("USDC");
    expect(placeOf(named)).toBe("refunded");
    const voided = withClosed(gone("v"), { ...BONK, state: "void", outcome: "Void", settle_mode: "Refund" });
    expect(placeOf(voided)).toBe("refunded");
  });

  test("the opening a row means at a reused address is the one its last event falls in", () => {
    const first = { ...BONK, opening: 1, closed_slot: "100" };
    const second = { ...BONK, opening: 2, closed_slot: "200" };
    const newestFirst = [second, first];
    expect(pickOpening(newestFirst, 90n)?.opening).toBe(1);
    expect(pickOpening(newestFirst, 150n)?.opening).toBe(2);
    expect(pickOpening(newestFirst, null)?.opening).toBe(2);
    expect(pickOpening(newestFirst, 300n)?.opening).toBe(2);
    expect(pickOpening([], 1n)).toBeNull();
  });

  test("each row's latest event, by slot", () => {
    const e = (campaign: string, slot: bigint, blockTime: bigint | null) =>
      ({ data: { campaign }, slot, blockTime }) as unknown as Parameters<typeof lastByCampaign>[0][number];
    const last = lastByCampaign([e("a", 1n, 10n), e("a", 5n, 50n), e("b", 2n, null), e("a", 3n, 30n)]);
    expect(last.get("a")).toEqual({ slot: 5n, at: 50n });
    expect(last.get("b")).toEqual({ slot: 2n, at: null });
  });

  test("places and counts: an entry that won nothing has no filter and no count of its own", () => {
    const rows = [
      row("open"),
      row("review", { state: "in_review" }),
      row("owed", { state: "paid", pending: true, payout: { kind: "owed", amount: 2n * SOL } }),
      // Its side lost and it is not settled yet: owed nothing, so not waiting.
      row("owed-nothing", { state: "paid", pending: true, payout: { kind: "owed", amount: 0n } }),
      gone("won", { received: settled(3n * SOL) }),
      gone("lost", { received: settled(0n) }),
      row("refunded", { state: "refunded", received: settled(SOL) }),
    ];
    expect(rows.map(placeOf)).toEqual(["live", "live", "waiting", "ended", "paid", "ended", "refunded"]);
    expect(countsOf(rows)).toEqual({ all: 7, live: 2, waiting: 1, paid: 1, refunded: 1 });
    expect(arrangeRows(rows, "paid", "latest").map((r) => r.campaign)).toEqual(["won"]);
    expect(arrangeRows(rows, "all", "latest")).toHaveLength(7);
  });

  test("Latest: waiting, then live, then finished, each newest first", () => {
    const rows = [
      gone("old-win", { received: settled(3n * SOL), at: 100n }),
      row("live-old", { at: 50n }),
      gone("new-win", { received: settled(3n * SOL), at: 300n }),
      row("live-new", { at: 400n }),
      row("owed", { state: "paid", pending: true, payout: { kind: "owed", amount: SOL }, at: 10n }),
      row("live-unknown", { at: null }),
    ];
    expect(arrangeRows(rows, "all", "latest").map((r) => r.campaign)).toEqual([
      ...["owed", "live-new", "live-old", "live-unknown", "new-win", "old-win"],
    ]);
  });

  test("Biggest pot compares within one currency, SOL first, and a pot never read goes last", () => {
    const pot = (yes: bigint) => ({ yes, no: 0n, prize: 0n, shareBps: 100 });
    const rows = [
      row("usdc-big", { money: "USDC", pot: pot(9_000_000_000n) }),
      row("sol-small", { pot: pot(SOL) }),
      gone("unread"),
      row("sol-big", { pot: pot(5n * SOL) }),
      gone("closed-prize", { ended: { chip: "paid", outcome: "No", pot: 2n * SOL, closedAt: null } }),
    ];
    expect(arrangeRows(rows, "all", "pot").map((r) => r.campaign)).toEqual([
      ...["sol-big", "closed-prize", "sol-small", "usdc-big", "unread"],
    ]);
  });

  test("Biggest win: wins first by the amount won within a currency, and the biggest win's multiple", () => {
    const half = { yes: 0n, no: SOL / 2n };
    const rows = [
      gone("small", { sides: { yes: SOL, no: 0n }, received: settled(2n * SOL) }),
      gone("lost", { received: settled(0n) }),
      gone("bonk", { sides: half, received: settled(6_531_805_991n) }),
      gone("usdc", { money: "USDC", sides: { yes: 1_000_000n, no: 0n }, received: settled(900_000_000n) }),
      row("live"),
    ];
    expect(arrangeRows(rows, "all", "win").map((r) => r.campaign)).toEqual(["bonk", "small", "usdc", "live", "lost"]);
    expect(bestWinOf(rows)).toMatchObject({ received: 6_531_805_991n, multiple: "13.0×" });
    expect(bestWinOf(rows)?.row.campaign).toBe("bonk");
    expect(bestWinOf([gone("lost", { received: settled(0n) }), row("live")])).toBeNull();
  });
});

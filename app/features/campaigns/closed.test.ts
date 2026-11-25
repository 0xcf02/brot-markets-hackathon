/**
 * Purpose: closed campaigns on the home list (2026-11-12): a closed campaign is a card like a live one (its title, its
 *          chip, its state line), the two IslandDAO check-in campaigns read as their live cards did, "Paid" and
 *          "Voided" list live and closed together, "Closed" every campaign past entries (2026-11-14), while "Open" and
 *          "In review" stay as they were, the
 *          unlisted rules, the kinds, the search and "Saved" treat a closed card as any other, a campaign the live list
 *          still shows is not listed twice, and two campaigns at one address are never mixed (key, link, saved key).
 * Version: 0.1.1 (2026-11-14: "Closed" takes every campaign past entries)
 * Sprint:  10 (site: campaign list); the closed campaigns' history; outside the roadmap, 2026-11-14
 */
import { describe, expect, test } from "bun:test";

import type { Campaign } from "@/lib/api-client";
import { arrange, DEFAULT_FILTERS, type Filters } from "./arrange";
import { cardHref, cardKey, saveKeyOf } from "./card-key";
import { kindLabel } from "./card-parts";
import { closedCard, closedCards } from "./closed";
import { EMPTY_CLOSED, ISLAND_FIRST, ISLAND_SECOND, NOBODY_ENTERED, ONE_SIDED, PRICE_VOID } from "./closed-fixtures";
import { toCard } from "./model";

const NOW = 1_794_498_410n; // the read API's chain time when the two IslandDAO campaigns were looked for
const NONE = new Set<string>();
const ISLAND_QUESTION = "One last push for the culture! Will we see 60 check-ins on the final day of IslandDAO V5?";

function live(over: Partial<Campaign> = {}): Campaign {
  return {
    ...{ address: "FmDoXD1qx2ZfLr71WjrHHxFhLqDRkA6s24je1YfCj1Ho", id: "1", state: "open", kind: "PriceTouch" },
    ...{ status: "Open", outcome: "Unresolved", creator: "creator", creator_is_team: true },
    ...{ pool_yes: "1000000000", pool_no: "1000000000", prize_lamports: "0", entries_close_at: "1794600000" },
    ...{ deadline_at: "1794900000", review_ends_at: null, resolved_at: "0", target: "8366041574000" },
    ...{ metric_account: "APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5", price_exponent: -8, direction: "Above" },
    ...{ feed_id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", opens_at: "1794400000" },
    ...{ entries_count: 2, fee_bps: 1000, one_sided_fee_bps: 100, creator_share_bps: 100 },
    ...over,
  };
}

const f = (over: Partial<Filters>): Filters => ({ ...DEFAULT_FILTERS, ...over });
const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

describe("a closed campaign as a card", () => {
  test("the two IslandDAO campaigns read as their live cards did, and say how they ended", () => {
    for (const item of [ISLAND_FIRST, ISLAND_SECOND]) {
      const card = closedCard(item, NOW);
      expect(card).toMatchObject({
        ...{ title: ISLAND_QUESTION, kind: "CheckinMirror", state: "paid", chip: "paid", outcome: "No" },
        ...{ stateLine: "Result: NO · paid out", opening: 1, address: item.campaign, id: item.id },
        ...{ money: "SOL", creatorIsTeam: true, opensAt: BigInt(item.opens_at), listed: true },
      });
    }
    const second = closedCard(ISLAND_SECOND, NOW);
    expect([second.entries, second.yesLamports, second.noLamports]).toEqual([12, 14_100_000_000n, 9_250_000_000n]);
  });

  test("a void keeps its price sentence and its refund line", () => {
    const card = closedCard(PRICE_VOID, NOW);
    expect(card).toMatchObject({ state: "void", chip: "void", opening: 1, asset: "BTC/USD" });
    expect(card.title).toBe("BTC/USD reaches $90,000?");
    expect(card.stateLine).toBe("Voided · every entry gets its full amount back");
  });

  test("a USDC campaign keeps its currency", () => {
    expect(closedCard({ ...PRICE_VOID, currency: "Usdc" }, NOW).money).toBe("USDC");
  });
});

describe("the list's chips with closed campaigns in it", () => {
  const open = toCard(live({ id: "10", address: "OpenOpenOpenOpenOpenOpenOpenOpenOpenOpenOp" }), NOW);
  const settling = toCard(
    live({
      id: "11",
      state: "paid",
      status: "Settling",
      outcome: "Yes",
      address: "PaidPaidPaidPaidPaidPaidPaidPaidPaidPaidPa",
    }),
    NOW,
  );
  const review = toCard(
    live({
      id: "12",
      state: "in_review",
      status: "InReview",
      outcome: "Yes",
      address: "RevRevRevRevRevRevRevRevRevRevRevRevRevRe",
    }),
    NOW,
  );
  const closed = closedCards([ISLAND_FIRST, ISLAND_SECOND, PRICE_VOID, EMPTY_CLOSED], NOW, [open, settling, review]);
  const all = [open, settling, review, ...closed];

  test("'Paid' lists the live paid campaign and the closed paid ones; 'Voided' the closed void; 'Closed' every one past entries; 'Open' and 'In review' do not change", () => {
    const show = { showUnlisted: true };
    expect(ids(arrange(all, f({ state: "paid", ...show }), NONE)).sort()).toEqual(
      ["11", ISLAND_FIRST.id, ISLAND_SECOND.id].sort(),
    );
    expect(ids(arrange(all, f({ state: "void", ...show }), NONE)).sort()).toEqual(
      [PRICE_VOID.id, EMPTY_CLOSED.id].sort(),
    );
    expect(ids(arrange(all, f({ state: "open", ...show }), NONE))).toEqual(["10"]);
    expect(ids(arrange(all, f({ state: "in_review", ...show }), NONE))).toEqual(["12"]);
    // 2026-11-14 (Ronaldo): "Closed" is every campaign that no longer takes entries, live or closed.
    expect(ids(arrange(all, f({ state: "closed", ...show }), NONE)).sort()).toEqual(
      ["11", "12", ISLAND_FIRST.id, ISLAND_SECOND.id, PRICE_VOID.id, EMPTY_CLOSED.id].sort(),
    );
    expect(arrange([open, settling, review], f({ state: "paid", ...show }), NONE).map((c) => c.id)).toEqual(["11"]);
  });

  test("the unlisted rules apply: a closed campaign nobody entered needs the switch, as a live one does", () => {
    expect(closed.find((c) => c.id === EMPTY_CLOSED.id)?.listed).toBe(false);
    expect(ids(arrange(all, f({ state: "void" }), NONE))).toEqual([PRICE_VOID.id]);
    expect(ids(arrange(all, f({ state: "void", showUnlisted: true }), NONE)).sort()).toEqual(
      [PRICE_VOID.id, EMPTY_CLOSED.id].sort(),
    );
    // The team's unlisting binds an id and an opening time (home-page.tsx): marked, a closed card leaves the default list.
    const hidden = closed.map((c) =>
      cardKey(c) === `${ISLAND_FIRST.id}@${ISLAND_FIRST.opens_at}` ? { ...c, listed: false } : c,
    );
    expect(ids(arrange(hidden, f({ state: "paid" }), NONE))).toEqual([ISLAND_SECOND.id]);
    expect(ids(arrange(hidden, f({ state: "paid", showUnlisted: true }), NONE))).toContain(ISLAND_FIRST.id);
  });

  test("kinds and search treat a closed card as any other", () => {
    const paid = f({ state: "paid", showUnlisted: true });
    expect(ids(arrange(all, { ...paid, kind: "CheckinMirror" }, NONE)).sort()).toEqual(
      [ISLAND_FIRST.id, ISLAND_SECOND.id].sort(),
    );
    expect(ids(arrange(all, { ...paid, query: "islanddao" }, NONE)).sort()).toEqual(
      [ISLAND_FIRST.id, ISLAND_SECOND.id].sort(),
    );
    expect(ids(arrange(all, { ...paid, query: "5GVbvMYew6BZ" }, NONE))).toEqual([ISLAND_FIRST.id]);
  });

  test("'Saved' keeps a campaign saved while live, after it closes", () => {
    expect(ids(arrange(all, f({ state: "saved" }), new Set([ISLAND_SECOND.campaign])))).toEqual([ISLAND_SECOND.id]);
  });
});

describe("one id, more than one campaign", () => {
  const later = {
    ...PRICE_VOID,
    opening: 2,
    opens_at: "1791000000",
    closed_at: "1791100000",
    closed_slot: "410000000",
  };
  const liveAgain = toCard(live({ id: "7", address: PRICE_VOID.campaign, opens_at: "1792000000" }), NOW);

  test("each opening is its own card: its key, its link, and its saved key", () => {
    const [older, newer] = closedCards([PRICE_VOID, later], NOW, []);
    expect([cardKey(older), cardKey(newer)]).toEqual(["7@1790000000", "7@1791000000"]);
    expect([cardHref(older), cardHref(newer)]).toEqual(["/c/7?opening=1", "/c/7?opening=2"]);
    expect(cardHref(older, "yes")).toBe("/c/7?opening=1&side=yes");
    expect(cardHref(liveAgain)).toBe("/c/7");
    // Without a live one, the latest keeps the bare address (a saved campaign stays saved), the earlier one is apart.
    expect([saveKeyOf(older), saveKeyOf(newer)]).toEqual([`${PRICE_VOID.campaign}#1`, PRICE_VOID.campaign]);
  });

  test("beside a live campaign at the same address, the live one holds the bare address", () => {
    const closedOnes = closedCards([PRICE_VOID, later], NOW, [liveAgain]);
    expect(closedOnes.map(saveKeyOf)).toEqual([`${PRICE_VOID.campaign}#1`, `${PRICE_VOID.campaign}#2`]);
    expect(saveKeyOf(liveAgain)).toBe(PRICE_VOID.campaign);
    const keys = [liveAgain, ...closedOnes].map(cardKey);
    expect(new Set(keys).size).toBe(3);
    // Saving the live one marks neither closed card.
    const saved = new Set([saveKeyOf(liveAgain)]);
    expect(arrange([liveAgain, ...closedOnes], f({ state: "saved", showUnlisted: true }), saved)).toEqual([liveAgain]);
  });

  test("a closed campaign the live list still shows is that card, not a second one", () => {
    const sameOpening = toCard(
      live({
        id: "7",
        address: PRICE_VOID.campaign,
        opens_at: PRICE_VOID.opens_at,
        state: "void",
        status: "Settling",
        outcome: "Void",
      }),
      NOW,
    );
    expect(closedCards([PRICE_VOID, later], NOW, [sameOpening]).map((c) => c.opening)).toEqual([2]);
  });
});

describe("a refund is never shown as paid (2026-11-13)", () => {
  test("one baker on one side: the chip says Refunded and the line says every entry was refunded", () => {
    const card = closedCard(ONE_SIDED, NOW);
    expect(card).toMatchObject({ state: "paid", chip: "refunded", outcome: "No", entries: 1 });
    expect(card.stateLine).toBe("Result: NO · every entry refunded");
    expect(card.title).toBe("JLP/USD falls to $3?");
  });

  test("a campaign nobody entered says so", () => {
    expect(closedCard(NOBODY_ENTERED, NOW)).toMatchObject({
      chip: "refunded",
      stateLine: "Result: NO · nobody entered",
    });
  });

  test("a split stays Paid, and an older indexer without the mode still reads as before", () => {
    expect(closedCard({ ...ISLAND_SECOND, settle_mode: "Split" }, NOW).chip).toBe("paid");
    expect(closedCard({ ...ONE_SIDED, settle_mode: undefined }, NOW).chip).toBe("paid");
    expect(closedCard({ ...ONE_SIDED, settle_mode: null }, NOW).chip).toBe("paid");
  });

  test("a live campaign settled one-sided is Refunded too, waiting for its payout until it is sent", () => {
    const settling = toCard(live({ state: "paid", status: "Settling", outcome: "Yes", settle_mode: "OneSided" }), NOW);
    expect([settling.chip, settling.stateLine]).toEqual([
      "refunded",
      "Result: YES · every entry refunded · waiting for payout",
    ]);
    const split = toCard(live({ state: "paid", status: "Settling", outcome: "Yes", settle_mode: "Split" }), NOW);
    expect([split.chip, split.stateLine]).toEqual(["final", "Result: YES · waiting for payout"]);
  });

  test('"Paid" leaves the refunds out, and "Refunded" lists only them', () => {
    const cards = [ISLAND_SECOND, ONE_SIDED, NOBODY_ENTERED, PRICE_VOID].map((i) => closedCard(i, NOW));
    const shown = (state: Filters["state"]) => ids(arrange(cards, f({ state, showUnlisted: true }), NONE));
    expect(shown("paid")).toEqual([ISLAND_SECOND.id]);
    expect(shown("refunded").sort()).toEqual([NOBODY_ENTERED.id, ONE_SIDED.id].sort());
    expect(shown("void")).toEqual([PRICE_VOID.id]);
  });
});

describe("a closed kind 19 card's label (Sprint 49)", () => {
  // Pyth's SOL/USD and ETH/USD feed ids (public), named so no line pairs the word "key" with a 64-digit value.
  const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
  const ETH = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
  const duel = {
    format: "Duel",
    deadline_at: "1764604800",
    subjects: [
      { source: "PythPrice", field: 0, key: SOL, group: 0 },
      { source: "PythPrice", field: 0, key: ETH, group: 1 },
    ],
    order_desc: false,
    line: null,
    epochs: null,
  };
  test("by its format when the item carries a `cake`; \"A two-answer question\" without; another kind as before", () => {
    // A `cake` names its item only when the two share a deadline (red team L6): the card's own is the cake's here.
    const of = (more: object) =>
      kindLabel(closedCard({ ...ISLAND_FIRST, kind: "CakeAnswer", deadline_at: duel.deadline_at, ...more }, NOW));
    expect(of({ cake: duel })).toBe("Head to head");
    expect(of({ cake: duel, deadline_at: "1764604801" })).toBe("A two-answer question");
    expect(of({ cake: { ...duel, format: "OverUnder" } })).toBe("Above or below");
    expect([of({}), of({ cake: null })]).toEqual(["A two-answer question", "A two-answer question"]);
    const island = closedCard(ISLAND_FIRST, NOW);
    expect(kindLabel(closedCard({ ...ISLAND_FIRST, cake: duel }, NOW))).toBe(kindLabel(island));
  });
});

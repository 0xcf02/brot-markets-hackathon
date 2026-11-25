/**
 * Purpose: kind 19's answer names on the list surfaces (Sprint 48's open item 6, a precondition of bit 19; lane qs's
 *          `9ed8963c`, a list item's `cake`): the SDK's schemas take `cake` on a closed campaign, a wallet's entry, an
 *          opening and a live campaign, each optional and nullable, so an older indexer still parses; a closed card
 *          ("Answered recently"), its state line and its kind label, a closed row of My entries (its question, its
 *          answers, "Answer: <name>"), My wins and the Victory Screen read from the indexer name a closed kind 19
 *          campaign's answers and say "Head to head" or "Above or below"; with no `cake`, or one whose content was not
 *          rebuilt, each keeps the neutral pair and "A two-answer question"; a closed row's `house_demo` hides a
 *          demonstration with no Cake route, and `null` still counts as "maybe a demonstration"; a campaign of another
 *          kind says exactly what it said. Needs no binary.
 *          Filter: `bun test tests/ -t "kind 19 on the list surfaces"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import {
  CakeNamesSchema,
  ClosedCampaignSchema,
  PublicCampaignSchema,
  WalletEntrySchema,
  type CakeNames,
  type ClosedCampaign,
} from "@brot/sdk/schemas";

import { CAKE_COPY } from "../../app/features/cake/copy";
import { itemCakeOf } from "../../app/features/cake/naming";
import { closedCard, closedToCampaign } from "../../app/features/campaigns/closed";
import { ISLAND_FIRST } from "../../app/features/campaigns/closed-fixtures";
import { stateLine } from "../../app/features/campaigns/state-line";
import { withClosed } from "../../app/features/my-entries/closed-rows";
import { MINE } from "../../app/features/my-entries/copy";
import type { Row } from "../../app/features/my-entries/model";
import { hiddenDemo } from "../../app/features/my-wins/model";
import { closedQuestionOf } from "../../app/features/victory/closed-question";
import { closedWinCampaignOf, winView } from "../../app/features/victory/present";

const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const ETH = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
const POOL = "4h6FYbK7f75c1vKxGdu83yWi2H31diLjxS1xbQGhMap9";
const NOW = 1_764_700_000n;

/** A price duel as lane qs serves it: SOL in group 0, ETH in group 1; YES backs group 1 when `order_desc`. */
const DUEL: CakeNames = {
  format: "Duel",
  deadline_at: "1764604800",
  subjects: [
    { source: "PythPrice", field: 0, key: SOL, group: 0 },
    { source: "PythPrice", field: 0, key: ETH, group: 1 },
  ],
  order_desc: true,
  line: null,
  epochs: null,
};
const LINE: CakeNames = {
  format: "OverUnder",
  deadline_at: "1764604800",
  subjects: [{ source: "StakePoolYield", field: 0, key: POOL, group: 0 }],
  order_desc: false,
  line: { value: "250", unit: "bps" },
  epochs: { start: "700", end: "702" },
};
/** The content not rebuilt: the event's own fields only. */
const BARE: CakeNames = { ...DUEL, subjects: DUEL.subjects.map((s) => ({ ...s, group: null })), order_desc: null };

// An item's `cake` names it only when the two share a deadline (red team L6): the fixture's is the cake's own.
const closed = (more: Partial<ClosedCampaign>): ClosedCampaign =>
  ClosedCampaignSchema.parse({
    ...{ ...ISLAND_FIRST, kind: "CakeAnswer", outcome: "Yes", state: "paid" },
    ...(more.cake && typeof more.cake === "object" && "deadline_at" in more.cake
      ? { deadline_at: more.cake.deadline_at }
      : {}),
    ...more,
  });
const shell = { campaign: ISLAND_FIRST.campaign, state: "closedAccount", sentence: null, title: "x" } as unknown as Row;

describe("kind 19 on the list surfaces", () => {
  test("a `cake` of another deadline is another opening's and names nothing (red team L6)", () => {
    const same = closed({ cake: DUEL });
    expect(itemCakeOf(same)?.names).not.toBeNull();
    expect(itemCakeOf({ ...same, deadline_at: "1764604801" })).toBeNull();
    // An item with no deadline of its own never uses a cake's names (the diff audit's L4).
    expect(itemCakeOf({ kind: "CakeAnswer", cake: DUEL })).toBeNull();
    expect(closedQuestionOf({ ...same, deadline_at: "1764604801" })).toBe("A two-answer question?");
    expect(closedWinCampaignOf({ ...same, deadline_at: "1764604801" }).answers).toBeUndefined();
  });

  test("the schemas take `cake` on each list item, null, absent, and from an older indexer", () => {
    expect(CakeNamesSchema.parse(DUEL)).toEqual(DUEL);
    expect(closed({ cake: DUEL }).cake).toEqual(DUEL);
    expect(closed({ cake: null }).cake).toBeNull();
    expect(closed({}).cake).toBeUndefined();
    expect(ClosedCampaignSchema.parse(ISLAND_FIRST).cake).toBeUndefined();
    // A group past 1 and a unit the site does not know parse; eleven subjects and a fractional line do not.
    const odd = { ...LINE, line: { value: "1", unit: "percent" }, subjects: [{ ...LINE.subjects[0]!, group: 7 }] };
    expect(CakeNamesSchema.parse(odd).line?.unit).toBe("percent");
    expect(
      itemCakeOf({ kind: "CakeAnswer", cake: CakeNamesSchema.parse(odd), deadline_at: "1764604800" })?.sentence,
    ).toBeNull();
    expect(() => CakeNamesSchema.parse({ ...DUEL, subjects: Array(11).fill(DUEL.subjects[0]) })).toThrow();
    expect(() => CakeNamesSchema.parse({ ...LINE, line: { value: "1.5", unit: "bps" } })).toThrow();
    // One odd `cake` never fails its item, so never its page: it reads as none.
    expect(closed({ cake: { ...DUEL, subjects: Array(11).fill(DUEL.subjects[0]) } as never }).cake).toBeNull();
    expect(closed({ cake: "x" as never }).cake).toBeNull();
    for (const schema of [WalletEntrySchema, PublicCampaignSchema]) expect(Object.keys(schema.shape)).toContain("cake");
    expect(Object.keys(WalletEntrySchema.shape)).toContain("house_demo");
    expect(WalletEntrySchema.shape.cake.safeParse(undefined).success).toBe(true);
    expect(PublicCampaignSchema.shape.cake.safeParse(null).success).toBe(true);
  });

  test("an item's names: a duel's sides in the order YES backs, a line's Above and Below, the kind by its format", () => {
    expect(itemCakeOf({ kind: "CakeAnswer", cake: DUEL, deadline_at: "1764604800" })).toEqual({
      names: { yes: "ETH", no: "SOL" },
      sentence: expect.stringMatching(/^Does ETH rise more than SOL, in %, from the opening to /),
      kindName: "Head to head",
    });
    const line = itemCakeOf({ kind: "CakeAnswer", cake: LINE, deadline_at: "1764604800" });
    expect([line?.names, line?.kindName]).toEqual([{ yes: "Above", no: "Below" }, "Above or below"]);
    expect(line?.sentence).toContain("from epoch 700 to epoch 702: Above or Below +2.50%");
    // Nothing without a `cake`, on another kind, or on a `cake` that is not kind 19's item.
    expect(itemCakeOf({ kind: "CakeAnswer", cake: null })).toBeNull();
    expect(itemCakeOf({ kind: "CakeAnswer" })).toBeNull();
    expect(itemCakeOf({ kind: "PriceTouch", cake: DUEL })).toBeNull();
    // The content not rebuilt: the format still names the kind; no answer and no sentence.
    expect(itemCakeOf({ kind: "CakeAnswer", cake: BARE, deadline_at: "1764604800" })).toEqual({
      names: null,
      sentence: null,
      kindName: "Head to head",
    });
  });

  test("Answered recently: a closed card asks its question, names its result and its kind", () => {
    const card = closedCard(closed({ cake: DUEL }), NOW);
    expect(card.title).toMatch(/^Does ETH rise more than SOL, in %, from the opening to .+\?$/);
    expect(card.cake?.names).toEqual({ yes: "ETH", no: "SOL" });
    expect(card.cake?.kindName).toBe("Head to head");
    expect(closedCard(closed({ cake: LINE }), NOW).cake?.kindName).toBe("Above or below");
    expect(card.stateLine).toBe("Result: ETH · paid out");
    expect(stateLine(closedToCampaign(closed({ cake: DUEL, outcome: "No" })))).toBe("Result: SOL · paid out");
    // The fallback: no `cake`, or one that names nothing.
    for (const cake of [undefined, null, BARE]) {
      const plain = closedCard(closed({ cake }), NOW);
      expect([plain.title, plain.cake?.names ?? null]).toEqual(["A two-answer question?", null]);
      expect(plain.stateLine).toBe(`Result: ${CAKE_COPY.neutral.yes} · paid out`);
      expect(plain.cake?.kindName).toBe(cake === BARE ? "Head to head" : undefined);
    }
  });

  test("a campaign of another kind says what it said, whatever rides on the item", () => {
    const before = closedCard(ClosedCampaignSchema.parse(ISLAND_FIRST), NOW);
    const after = closedCard(ClosedCampaignSchema.parse({ ...ISLAND_FIRST, cake: DUEL, house_demo: false }), NOW);
    expect([after.title, after.stateLine, after.cake]).toEqual([before.title, before.stateLine, undefined]);
    expect(MINE.answer("Yes")).toBe("Answer: YES");
    expect(MINE.answer("No")).toBe("Answer: NO");
    expect(MINE.answer("Void")).toBe("Voided");
  });

  test("My entries: a closed row's question, answers and `house_demo`; the neutral pair without a `cake`", () => {
    const row = withClosed(shell, closed({ cake: DUEL, house_demo: false }));
    expect(row.title).toMatch(/^Does ETH rise more than SOL/);
    expect([row.answers, row.houseDemo, row.sentence?.kind]).toEqual([{ yes: "ETH", no: "SOL" }, false, "CakeAnswer"]);
    expect(MINE.answer("Yes", row.answers)).toBe("Answer: ETH");
    const plain = withClosed(shell, closed({ house_demo: null }));
    expect([plain.title, plain.answers, plain.houseDemo]).toEqual(["A two-answer question", undefined, null]);
    expect(MINE.answer("No", CAKE_COPY.neutral)).toBe("Answer: Second answer");
    expect(withClosed(shell, closed({})).houseDemo).toBeUndefined();
  });

  test("My wins: the item's flag hides a demonstration; unknown (null) and absent still wait for the Cake route", () => {
    const of = (house_demo: boolean | null | undefined) => withClosed(shell, closed({ cake: DUEL, house_demo }));
    const none = new Map<string, boolean>();
    expect([hiddenDemo(of(true), none), hiddenDemo(of(false), none)]).toEqual([true, false]);
    expect([hiddenDemo(of(true)), hiddenDemo(of(false))]).toEqual([true, false]);
    // `null` counts as "maybe a demonstration": hidden until the route says it is none.
    expect([hiddenDemo(of(null), none), hiddenDemo(of(undefined), none)]).toEqual([true, true]);
    const says = new Map([[ISLAND_FIRST.campaign, false]]);
    expect([hiddenDemo(of(null), says), hiddenDemo(of(undefined), says)]).toEqual([false, false]);
    // A row of no known kind never trusts a flag it cannot place.
    expect(hiddenDemo({ ...shell, houseDemo: false }, none)).toBe(true);
  });

  test("the Victory Screen from the indexer: the answers' names and the question; a demonstration stays off", () => {
    const item = closed({ cake: DUEL, house_demo: false });
    const data = closedWinCampaignOf(item);
    expect([data.answers, data.demo]).toEqual([{ yes: "ETH", no: "SOL" }, false]);
    expect(closedQuestionOf(item)).toMatch(/^Does ETH rise more than SOL, in %, from the opening to .+\?$/);
    const win = { put: { yes: 2n, no: 0n, turbo: 0n, voucher: 0n }, back: { amount: 5n, turbo: 0n }, settledAt: 1n };
    const view = winView(data, win as never, closedQuestionOf(item), null, "https://example.invalid", true);
    expect([view.outcomeWord, view.sides]).toEqual(["ETH", "ETH"]);
    // Without a `cake`: the neutral pair and the fallback question, as before.
    const plain = closedWinCampaignOf(closed({ house_demo: false }));
    expect(plain.answers).toBeUndefined();
    expect(closedQuestionOf(closed({}))).toBe("A two-answer question?");
    // The names never lift a demonstration: `house_demo` true, or unknown on a House opening, keeps it off.
    expect(closedWinCampaignOf(closed({ cake: DUEL, house_demo: true })).demo).toBe(true);
    expect(closedWinCampaignOf(closed({ cake: DUEL, house_demo: null, origin: "House" })).demo).toBe(true);
  });
});

/**
 * Purpose: the read API's check of the indexer's `cake` and `house_demo` (Sprint 49, lane qs and its fix round;
 *          src/cake-names.ts, team-labels.ts): the object is rebuilt from known fields only; the format and each subject's
 *          source come from closed lists (the indexer's "unknown" is never passed on), a key has the form of its source,
 *          a group is 0, 1 or null, a line sits only on an over/under, epochs only on stake pools, the deadline is above
 *          zero and at most ten subjects; anything else is `null`. The parsed items are paired with the raw ones by
 *          their key (address, id, opening time), never by position, also when the parsed list is shorter or in
 *          another order, and a key two raw items share has no extras.
 * Version: 0.1.0
 * Sprint:  49 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";

import { POOL_A } from "../../indexer/tests/cake-born";
import { parseCakeNames, parseHouseDemo } from "../src/cake-names";
import { pairByKey } from "../src/team-labels";

const FEED = "a1".repeat(32);
const good = {
  ...{ format: "OverUnder", deadline_at: "1800600000", order_desc: false },
  subjects: [{ source: "StakePoolSize", field: 0, key: POOL_A, group: 0 }],
  ...{ line: { value: "-5000000000", unit: "lamports" as const }, epochs: { start: "700", end: "702" } },
};
const price = { source: "PythPrice", field: 0, key: FEED, group: 1 };
const duelOf = { ...good, format: "Duel", subjects: [price, { ...price, group: 0 }], line: null, epochs: null };

describe("the check of the indexer's cake", () => {
  test("a known shape is rebuilt from its known fields only", () => {
    expect(parseCakeNames(good)).toEqual(good);
    const noisy = { ...good, wallet: "x", subjects: [{ ...good.subjects[0], baseline: { value: "1" } }] };
    expect(parseCakeNames(noisy)).toEqual(good);
    expect(parseCakeNames({ ...good, line: null, epochs: null, order_desc: null })).toMatchObject({ line: null });
    expect(parseCakeNames({ ...good, subjects: [{ ...price, group: null }], epochs: null })?.subjects).toEqual([
      { ...price, group: null },
    ]);
    expect(parseCakeNames(duelOf)).toEqual(duelOf);
  });

  test("null for null, an absent field or anything unknown", () => {
    const subject = good.subjects[0]!;
    const bad: unknown[] = [
      ...[null, undefined, "Duel", [], {}],
      ...[
        { ...good, format: 3 },
        { ...good, format: "over under", line: null },
        { ...good, deadline_at: 1_800_600_000 },
      ],
      ...[
        { ...good, subjects: [] },
        { ...good, subjects: Array(11).fill(subject) },
        { ...good, subjects: "x" },
      ],
      ...[
        { ...good, subjects: [{ ...subject, key: "0x" }] },
        { ...good, subjects: [{ ...subject, group: 256 }] },
      ],
      ...[
        { ...good, subjects: [{ ...subject, field: -1 }] },
        { ...good, subjects: [{ ...subject, source: "" }] },
      ],
      ...[
        { ...good, subjects: [{ source: "PythPrice", field: 0, key: POOL_A }] },
        { ...good, order_desc: "true" },
      ],
      ...[
        { ...good, line: { value: "1", unit: "sol" } },
        { ...good, line: { value: "1.5", unit: "bps" } },
      ],
      ...[
        { ...good, line: undefined },
        { ...good, epochs: { start: "700" } },
        { ...good, epochs: { start: -1 } },
      ],
    ];
    for (const raw of bad) expect([JSON.stringify(raw), parseCakeNames(raw)]).toEqual([JSON.stringify(raw), null]);
  });

  test("a value no chain can make is null: closed lists, key forms, groups, line, epochs, deadline", () => {
    const subject = good.subjects[0]!;
    const bad: Record<string, unknown> = {
      "a format no one names": { ...good, format: "Anything", line: null },
      "the indexer's unknown format": { ...good, format: "unknown", line: null },
      "a source no one names": { ...good, subjects: [{ ...subject, source: "Anything" }] },
      "the indexer's unknown source": { ...good, subjects: [{ ...subject, source: "unknown" }] },
      "group 2": { ...good, subjects: [{ ...subject, group: 2 }] },
      "group 200": { ...good, subjects: [{ ...subject, group: 200 }] },
      "a price keyed by an account": { ...good, subjects: [{ ...price, key: POOL_A }], epochs: null },
      "a pool keyed by a feed id": { ...good, subjects: [{ ...subject, key: FEED }] },
      "a feed id in capitals": { ...good, subjects: [{ ...price, key: FEED.toUpperCase() }], epochs: null },
      "a line on a duel": { ...duelOf, line: { value: "1", unit: "bps" } },
      "epochs on a price": { ...good, subjects: [price], epochs: { start: "1", end: "2" } },
      "epochs on a duel of prices": { ...duelOf, epochs: { start: "1", end: "2" } },
      "a deadline of zero": { ...good, deadline_at: "0" },
      "a negative deadline": { ...good, deadline_at: "-1" },
      "a deadline past a u64's digits": { ...good, deadline_at: "9".repeat(21) },
    };
    for (const [what, raw] of Object.entries(bad)) expect([what, parseCakeNames(raw)]).toEqual([what, null]);
    // Ten subjects are the most; the same ten of a duel pass.
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...price, group: i % 2 }));
    expect(parseCakeNames({ ...duelOf, subjects: ten })?.subjects).toHaveLength(10);
  });

  test("house_demo is a boolean or null", () => {
    expect([true, false, null, undefined, 1, "true", {}].map(parseHouseDemo)).toEqual([
      ...[true, false, null, null, null, null, null],
    ]);
  });
});

describe("the parsed items are paired with the raw ones by key", () => {
  const at = (id: string, over: Record<string, unknown> = {}) => ({ campaign: POOL_A, id, opens_at: "100", ...over });
  const raw = (items: unknown[]) => ({ items });

  test("a shorter and reordered parsed list gets each raw item's own extras", () => {
    const [a, b, c] = [
      at("1", { cake: duelOf, house_demo: true }),
      at("2", { cake: good, house_demo: false }),
      at("3"),
    ];
    const paired = pairByKey([at("3"), at("2")], raw([a, b, c]));
    expect(paired.map((p) => [p.item.id, p.cake?.format ?? null, p.houseDemo])).toEqual([
      ["3", null, null],
      ["2", "OverUnder", false],
    ]);
  });

  test("a raw list that lost an item, or has no items, gives none; a shared key gives none", () => {
    const one = at("1", { cake: duelOf, house_demo: true });
    expect(pairByKey([at("1"), at("2")], raw([one])).map((p) => p.cake?.format ?? null)).toEqual(["Duel", null]);
    expect(pairByKey([at("1")], raw([])).map((p) => p.cake)).toEqual([null]);
    expect(pairByKey([at("1")], null).map((p) => p.cake)).toEqual([null]);
    const twin = at("1", { cake: good, house_demo: false });
    expect(pairByKey([at("1")], raw([one, twin])).map((p) => [p.cake, p.houseDemo])).toEqual([[null, null]]);
    expect(pairByKey([at("1")], raw([null, "x", { ...one, id: 1 }])).map((p) => p.cake)).toEqual([null]);
  });
});

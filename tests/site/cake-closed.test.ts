/**
 * Purpose: a closed kind 19 campaign named from its Cake route, and a closed demonstration kept off the win surfaces
 *          by the closed item's flag (Sprint 47's open items 9 and 12; lane qs's `47a3fcd1`): the SDK's schemas take the
 *          route's `group`, `order_desc`, `line` and `epochs` and the closed item's `house_demo`, and an older indexer's
 *          shapes without them; a duel's answers by its groups and order (YES on group 1 when `order_desc`), F2's
 *          "Above" and "Below", each sentence from the live page's templates (prices, a rate or size duel, a line in bps
 *          or in lamports, by epoch); a null or absent field gives `null`, so the page keeps the neutral pair and "A
 *          two-answer question"; the closed page's result word by those names; `closedWinCampaignOf` by `house_demo`,
 *          with Sprint 47's [PROP] only when the flag is absent. Sprint 48's fix round: an unknown flag (null) hidden on
 *          a House opening; the kind named by its format; the item's own route only; a group past 1 or an unknown unit
 *          names nothing; a rate's void sentence. Needs no binary.
 *          Filter: `bun test tests/ -t "a closed kind 19 campaign"`.
 * Version: 0.1.1 (Sprint 48's fix round)
 * Sprint:  48 (lane qw, second pass; the fix round)
 */
import { describe, expect, test } from "bun:test";

import { CakeRouteSchema, ClosedCampaignSchema, type CakeRoute } from "@brot/sdk/schemas";

import { closedCakeOf, routeAnswers, routeFits, routeSentence } from "../../app/features/cake/route-names";
import { CAKE_COPY, cakeRule } from "../../app/features/cake/copy";
import { closedFacts } from "../../app/features/campaign-page/closed-view";
import { ISLAND_FIRST } from "../../app/features/campaigns/closed-fixtures";
import { closedWinCampaignOf } from "../../app/features/victory/present";

const SOL = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const ETH = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";
const [P1, P2, P3] = [
  "4h6FYbK7f75c1vKxGdu83yWi2H31diLjxS1xbQGhMap9",
  "2xVpdu1ix75FFL7aEgaYWAeeMnRMUYtrvn2QCzvdMwvz",
  "3Ls1bg6YafMapNLwZMmNn63sEAiwWYjskJqyaddMsBTZ",
];
type Subject = { source: string; key: string; group?: number | null };
const route = (format: string, subjects: Subject[], more: Record<string, unknown> = {}): CakeRoute =>
  CakeRouteSchema.parse({
    ...{ as_of_slot: "1", chain_time: "1764000100", campaign: P2, opening: 1, cake: P1, complete: true },
    ...{ format, answer_count: 2, content_hash: "ab".repeat(32) },
    flags: { house_demo: false, manipulable: false, ledger: false },
    ...{ opens_at: "1764000000", deadline_at: "1764604800", created_slot: "1" },
    subjects: subjects.map((s) => ({ field: 0, baseline: null, measure: null, ...s })),
    ...{ result: null, released: true },
    ...more,
  });
const duel = (orderDesc: boolean | null) =>
  route(
    "Duel",
    [
      { source: "PythPrice", key: SOL, group: 0 },
      { source: "PythPrice", key: ETH, group: 1 },
    ],
    { order_desc: orderDesc, line: null, epochs: null },
  );
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

describe("a closed kind 19 campaign", () => {
  test("the schemas take the new fields, and an older indexer's shapes without them", () => {
    expect(duel(true).order_desc).toBe(true);
    expect(duel(true).subjects.map((s) => s.group)).toEqual([0, 1]);
    const older = route("Duel", [{ source: "PythPrice", key: SOL }]);
    expect([older.order_desc, older.line, older.epochs, older.subjects[0]!.group]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(() => route("OverUnder", [], { line: { value: "1.5", unit: "bps" } })).toThrow();
    expect(ClosedCampaignSchema.parse({ ...ISLAND_FIRST, house_demo: true }).house_demo).toBe(true);
    expect(ClosedCampaignSchema.parse(ISLAND_FIRST).house_demo).toBeUndefined();
  });

  test("a duel named by its groups and order; F2 by Above and Below; each sentence from the live templates", () => {
    expect(routeAnswers(duel(false))).toEqual({ yes: "SOL", no: "ETH" });
    expect(routeAnswers(duel(true))).toEqual({ yes: "ETH", no: "SOL" });
    expect(routeSentence(duel(true))).toStartWith("Does ETH rise more than SOL, in %, from the opening to ");
    const epochs = { start: "700", end: "702" };
    const pools = [
      { source: "StakePoolSize", key: P1, group: 0 },
      { source: "StakePoolSize", key: P3, group: 0 },
      { source: "StakePoolSize", key: P2, group: 1 },
    ];
    const sizes = route("Duel", pools, { order_desc: false, line: null, epochs });
    expect(routeSentence(sizes)).toBe(
      `Does ${short(P1)} + ${short(P3)} gain more SOL than ${short(P2)} from epoch 700 to epoch 702`,
    );
    const rate = route(
      "Duel",
      pools.slice(1).map((s) => ({ ...s, source: "StakePoolYield" })),
      {
        ...{ order_desc: true, line: null, epochs },
      },
    );
    expect(routeSentence(rate)).toStartWith(`Does ${short(P2)}'s SOL per token rise more than ${short(P3)}'s`);
    const line = (source: string, value: string, unit: string) =>
      route("OverUnder", [{ source, key: P1, group: 0 }], { order_desc: false, line: { value, unit }, epochs });
    expect(routeAnswers(line("StakePoolYield", "250", "bps"))).toEqual({ yes: "Above", no: "Below" });
    expect(routeSentence(line("StakePoolYield", "250", "bps"))).toBe(
      `${short(P1)}'s SOL per token, from epoch 700 to epoch 702: Above or Below +2.50%`,
    );
    expect(routeSentence(line("StakePoolSize", "-5000000000", "lamports"))).toContain("Above or Below -5");
  });

  test("a null or absent field gives nothing, so the page keeps the neutral pair and its title", () => {
    expect([routeAnswers(duel(null)), routeSentence(duel(null))]).toEqual([null, null]);
    const noGroups = route("Duel", [{ source: "PythPrice", key: SOL, group: null }], { order_desc: false });
    expect(routeAnswers(noGroups)).toBeNull();
    const noEpochs = route("OverUnder", [{ source: "StakePoolYield", key: P1, group: 0 }], {
      ...{ order_desc: false, line: { value: "250", unit: "bps" }, epochs: null },
    });
    expect(routeSentence(noEpochs)).toBeNull();
    expect(routeSentence(route("OverUnder", [{ source: "StakePoolYield", key: P1, group: 0 }]))).toBeNull();
    const item = { ...ISLAND_FIRST, kind: "CakeAnswer", outcome: "Yes" as const, state: "paid" as const };
    expect(closedFacts(item).result).toBe(CAKE_COPY.neutral.yes);
    expect(closedFacts(item, routeAnswers(duel(true))).result).toBe("ETH");
    expect(closedFacts(item, null).result).toBe(CAKE_COPY.neutral.yes);
  });

  test("a win shows only on `house_demo: false`: true, null and absent hide it on every opening (the fix round, L8)", () => {
    const house = { ...ISLAND_FIRST, kind: "CakeAnswer", origin: "House" };
    expect(closedWinCampaignOf({ ...house, house_demo: true }).demo).toBe(true);
    expect(closedWinCampaignOf({ ...house, house_demo: false }).demo).toBe(false);
    expect(closedWinCampaignOf(house).demo).toBe(true);
    expect(closedWinCampaignOf({ ...house, origin: "Wallet" }).demo).toBe(true);
    // Unknown (null) is "maybe a demonstration": hidden on every opening, as My wins hides it; never on another kind.
    expect(ClosedCampaignSchema.parse({ ...ISLAND_FIRST, house_demo: null }).house_demo).toBeNull();
    expect(closedWinCampaignOf({ ...house, house_demo: null }).demo).toBe(true);
    expect(closedWinCampaignOf({ ...house, origin: "Wallet", house_demo: null }).demo).toBe(true);
    expect(closedWinCampaignOf({ ...house, origin: "Wallet", house_demo: false }).demo).toBe(false);
    expect(closedWinCampaignOf({ ...ISLAND_FIRST, origin: "House", house_demo: true }).demo).toBe(false);
  });

  test("the fix round: named by format, the item's own route only, an unknown group or unit names nothing", () => {
    // [FD 2026-11-24] "Head to head" (F3), "Above or below" (F2); "A two-answer question" when unknown [ORCH].
    expect([CAKE_COPY.kindOf(1), CAKE_COPY.kindOf("OverUnder"), CAKE_COPY.kindOf(null)]).toEqual([
      "Head to head",
      "Above or below",
      "A two-answer question",
    ]);
    expect(closedCakeOf(duel(false)).kindName).toBe("Head to head");
    const item = { campaign: P2, opening: 1 };
    expect([routeFits(duel(false), item), routeFits(duel(false), { ...item, opening: 2 })]).toEqual([true, false]);
    expect(routeFits(duel(false), { ...item, campaign: P1 })).toBe(false);
    const wide = route("Duel", [{ source: "PythPrice", key: SOL, group: 2 }], { order_desc: false });
    expect([wide.subjects[0]!.group, routeAnswers(wide)]).toEqual([2, null]);
    const odd = route("OverUnder", [{ source: "StakePoolYield", key: P1, group: 0 }], {
      ...{ order_desc: false, line: { value: "250", unit: "percent" }, epochs: { start: "700", end: "702" } },
    });
    expect([odd.line?.unit, routeSentence(odd)]).toEqual(["percent", null]);
    // A rate question voids on a pool with no tokens at the start (decision 18: only the end decides as -100%).
    const epochs = { from: 700n, to: 702n };
    expect(cakeRule({ source: "rate", epochs })).toContain("in its epoch, or a pool has no tokens at the start, the");
    expect(cakeRule({ source: "size", epochs })).not.toContain("no tokens");
  });
});

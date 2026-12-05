/**
 * Purpose: Brot's hours for gold and stocks wherever the site applies them, pure (QUESTION-FORMATS-SPEC 1.0.2 section
 *          7.10, P-1c; Sprint 45's fix round): the box's rule on every cluster, with the program's refusal named only
 *          where its build has the window (red team M-2); the last-minute words (coordinator 9); the early close's
 *          margin; deadlines past year 9999 refused without a throw (L-1); the co-creator's page (I-1); and the house
 *          opener's schedule, by the SDK's schema (the window, weekly) and the team panel (the calendar) (coordinator
 *          8). Needs no binary. Filter: `bun test tests/ -t "Brot's hours wherever the site applies them"`.
 * Version: 0.1.0
 * Sprint:  45 (lane qw's fix round)
 */
import { describe, expect, test } from "bun:test";

import { hexToBytes, ReaderKind } from "@brot/sdk/read";
import { HouseItemSchema, type HouseSchedule } from "@brot/sdk/schemas";
import type { CoSignReview } from "@brot/sdk/tx";

import { houseHoursProblems } from "../../app/features/admin/house/house-hours";
import { coSignHours } from "../../app/features/co-creator/cosign-hours";
import { HOURS_REFUSALS } from "../../app/features/feed-hours/copy";
import { hoursAt } from "../../app/features/open-campaign/hours-check";
import { at } from "./pyth-schedule";

const GOLD = "765d2ba906dbc32ca17cc11f5310a89e9ee1f6420508c63861f2f8ba4ee34bb2";
const BTC = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const GLXY = "67e031d1723e5c89e4a826d80b2f3b41a91b05ef6122d523b8829a02e0f563aa";
const MONDAY = at("2026-11-16", "12:00:00");
const SATURDAY = at("2026-11-21", "12:00:00");
const touch = (cluster: "devnet" | "mainnet", feedHex: string, now: bigint, deadlineAt: bigint) =>
  hoursAt({ cluster, kind: ReaderKind.PriceTouch, feedHex, now, deadlineAt });
const brief = (issues: ReturnType<typeof hoursAt>) => issues.map((i) => [i.place, i.tag, i.refusal]);

describe("Brot's hours wherever the site applies them", () => {
  test("every cluster: the refusal is named on both, the mainnet program having no window and the SDK refusing it all the same [FD 2026-12-04]", () => {
    expect(brief(touch("devnet", GOLD, MONDAY, SATURDAY))).toEqual([
      ["deadline", "Outside hours", "OutsideMarketWindow"],
    ]);
    expect(brief(touch("mainnet", GOLD, MONDAY, SATURDAY))).toEqual([
      ["deadline", "Outside hours", "OutsideMarketWindow"],
    ]);
    expect(brief(touch("mainnet", GLXY, at("2026-11-16", "14:00:00"), at("2026-11-17", "15:00:00")))).toEqual([
      ["feed", "Outside hours", "OutsideMarketWindow"],
    ]);
    expect(touch("mainnet", GLXY, at("2026-11-16", "15:00:00"), at("2026-11-17", "15:00:00"))).toEqual([]);
    expect(touch("devnet", GLXY, MONDAY, SATURDAY)).toEqual([]); // not on devnet's list: the SDK refuses it at row 4
    expect(touch("mainnet", BTC, SATURDAY, SATURDAY + 86_400n)).toEqual([]);
    const close = hoursAt({
      cluster: "mainnet",
      kind: ReaderKind.PriceAtClose,
      feedHex: GOLD,
      now: MONDAY,
      deadlineAt: SATURDAY,
    });
    expect(close).toHaveLength(1);
    expect(hoursAt({ cluster: "devnet", kind: 1, feedHex: GOLD, now: SATURDAY, deadlineAt: SATURDAY })).toEqual([]);
  });

  test("the last minute: the window's end or an early close, in their own words", () => {
    const tuesday = touch("devnet", GOLD, at("2026-11-17", "19:59:30"), at("2026-11-18", "12:00:00"));
    expect(tuesday.map((i) => [i.place, i.text, i.refusal])).toEqual([
      ["feed", HOURS_REFUSALS.lastMinute("Gold", "20:00").en, "OutsideMarketWindow"],
    ]);
    const thanksgiving = touch("devnet", GOLD, at("2026-11-26", "19:29:30"), at("2026-11-27", "12:00:00"));
    expect(thanksgiving.map((i) => [i.place, i.text, i.refusal])).toEqual([
      ["feed", HOURS_REFUSALS.lastMinute("Gold", "19:30").en, undefined],
    ]);
    expect(touch("devnet", GOLD, at("2026-11-17", "19:58:59"), at("2026-11-18", "12:00:00"))).toEqual([]);
  });

  test("a deadline past year 9999, or past what a date can name, is refused and never throws", () => {
    expect(brief(touch("devnet", GOLD, MONDAY, 253_402_534_800n))).toEqual([["deadline", "Off the list", undefined]]);
    for (const deadline of [9_000_000_000_000n, -9_000_000_000_000n]) {
      expect(() => touch("devnet", GOLD, MONDAY, deadline)).not.toThrow();
      expect(touch("devnet", GOLD, MONDAY, deadline)).toHaveLength(1);
    }
  });

  test("the co-creator's page: the reviewed opening held to the hours and the calendar", () => {
    const review = (over: Record<string, unknown>) =>
      ({
        opening: { kind: ReaderKind.PriceTouch, feedId: hexToBytes(GOLD), deadlineAt: SATURDAY },
        chainNow: MONDAY,
        ...over,
      }) as unknown as CoSignReview;
    expect(coSignHours(review({}), "devnet")).toBe(HOURS_REFUSALS.deadlineOutside("Gold").en);
    expect(coSignHours(review({}), "mainnet")).toBe(HOURS_REFUSALS.deadlineOutside("Gold").en);
    const christmas = {
      kind: ReaderKind.PriceTouch,
      feedId: hexToBytes(GOLD),
      deadlineAt: at("2026-12-25", "12:00:00"),
    };
    expect(coSignHours(review({ opening: christmas }), "devnet")).toBe(
      HOURS_REFUSALS.holiday("Gold", "2026-12-25", false).en,
    );
    const fine = { kind: ReaderKind.PriceTouch, feedId: hexToBytes(GOLD), deadlineAt: at("2026-11-18", "12:00:00") };
    expect(coSignHours(review({ opening: fine }), "devnet")).toBeNull();
    expect([coSignHours(review({ chainNow: null })), coSignHours(review({ opening: {} })), coSignHours(null)]).toEqual([
      null,
      null,
      null,
    ]);
  });

  test("the house opener's schedule: the window weekly by the SDK's schema, the calendar by the team panel", () => {
    const base = {
      name: "gold",
      kind: "PriceTouch",
      direction: "Above",
      metric_account: "11111111111111111111111111111111",
    };
    const item = (over: Record<string, unknown>) => ({ ...base, feed_id: GOLD, target: "1", ...over });
    const weekly = { start_at: Number(at("2026-11-23", "10:00:00")), every_secs: 604_800, duration_secs: 172_800 };
    expect(HouseItemSchema.safeParse(item(weekly)).success).toBe(true);
    expect(HouseItemSchema.safeParse(item({ ...weekly, every_secs: 86_400 })).success).toBe(false);
    expect(HouseItemSchema.safeParse(item({ ...weekly, start_at: Number(SATURDAY) })).success).toBe(false);
    expect(HouseItemSchema.safeParse(item({ ...weekly, duration_secs: 5 * 86_400 })).success).toBe(false);
    expect(HouseItemSchema.safeParse(item({ ...weekly, feed_id: BTC, every_secs: 3_600 })).success).toBe(true);
    const schedule = (over: Record<string, unknown>) => ({ version: 1, items: [item(over)] }) as HouseSchedule;
    const now = Number(at("2026-11-22", "12:00:00"));
    expect(houseHoursProblems(schedule(weekly), now, "devnet")).toEqual([]);
    const thursday = { start_at: Number(at("2026-11-26", "10:00:00")), every_secs: 604_800, duration_secs: 86_400 };
    expect(houseHoursProblems(schedule(thursday), now, "devnet")).toEqual([
      "gold: its deadline at 2026-12-25 10:00 UTC falls on a US exchange holiday",
    ]);
    expect(houseHoursProblems(schedule({ ...thursday, feed_id: BTC }), now, "devnet")).toEqual([]);
    const after = Number(at("2027-07-06", "00:00:00"));
    expect(houseHoursProblems(schedule(weekly), after, "devnet")).toEqual([
      "gold: the site's list of US exchange holidays ended 2027-07-05; refresh it first",
    ]);
  });
});

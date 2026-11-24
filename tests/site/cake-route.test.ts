/**
 * Purpose: the read API's Cake route on the site (`CakeRouteSchema`, app/features/cake/route.ts) [ORCH 2026-11-24]:
 *          the schema takes the route's shape (lane qs's services/indexer/src/api/cake.ts on `sprint-47-qs`) and refuses
 *          a broken one; the site's three rules: nothing final until the route says so (every record final and a result
 *          stored), a voided Cake's values never its result, `complete: false` shown as incomplete; the
 *          house-demonstration flag; a 404 is no Cake. Needs no binary.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import { CakeRouteSchema } from "@brot/sdk/schemas";

import { cakeRouteView, fetchCakeRoute } from "../../app/features/cake/route";

const FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const record = (final: boolean) => ({
  ...{ value: "10000000000", slot: "525722609", time: "1764000060", exponent: -8 },
  ...{ stale: false, exponent_changed: false, final },
});
const body = (o: { final?: boolean; result?: unknown; complete?: boolean; demo?: boolean } = {}) => ({
  ...{ as_of_slot: "525722700", chain_time: "1764000100", campaign: "2xVpdu1ix75FFL7aEgaYWAeeMnRMUYtrvn2QCzvdMwvz" },
  ...{ opening: 1, cake: "4h6FYbK7f75c1vKxGdu83yWi2H31diLjxS1xbQGhMap9", complete: o.complete ?? true },
  ...{ format: "Duel", answer_count: 2, content_hash: "ab".repeat(32) },
  flags: { house_demo: o.demo ?? false, manipulable: false, ledger: false },
  ...{ opens_at: "1764000000", deadline_at: "1764604800", created_slot: "525722600" },
  subjects: [
    { source: "PythPrice", field: 0, key: FEED, baseline: record(o.final ?? false), measure: record(o.final ?? false) },
  ],
  result: o.result ?? null,
  released: false,
});
const resolved = { state: "Resolved", winners: [0], void_reason: null, resolved_at: "1764604900", resolved_slot: "1" };
const voided = { state: "Void", winners: [], void_reason: "StaleFeed", resolved_at: "1764604900", resolved_slot: "1" };

describe("the Cake route on the site", () => {
  test("the schema takes the route's shape and refuses a broken one", () => {
    expect(CakeRouteSchema.parse(body({ final: true, result: resolved })).subjects[0]!.key).toBe(FEED);
    expect(() => CakeRouteSchema.parse({ ...body(), complete: "yes" })).toThrow();
    expect(() => CakeRouteSchema.parse({ ...body(), opens_at: 1764000000 })).toThrow();
  });

  test("nothing is final until every record is final and a result is stored", () => {
    expect(cakeRouteView(CakeRouteSchema.parse(body())).outcome).toEqual({ kind: "pending" });
    const notYet = cakeRouteView(CakeRouteSchema.parse(body({ final: false, result: resolved })));
    expect([notYet.final, notYet.outcome.kind]).toEqual([false, "pending"]);
    const done = cakeRouteView(CakeRouteSchema.parse(body({ final: true, result: resolved })));
    expect([done.final, done.outcome]).toEqual([true, { kind: "answer", winners: [0] }]);
  });

  test("a voided Cake's values are records, never its result; an incomplete index says so; the demo flag", () => {
    const v = cakeRouteView(CakeRouteSchema.parse(body({ final: true, result: voided, complete: false, demo: true })));
    expect(v.outcome).toEqual({ kind: "voided", reason: "StaleFeed" });
    expect(v.records[0]!.baseline?.value).toBe("10000000000");
    expect([v.incomplete, v.demo]).toEqual([true, true]);
  });

  test("a 404 is no Cake; another status throws; a 200 is checked", async () => {
    const answer = (status: number, json: unknown) => async () => ({ status, json: async () => json });
    expect(await fetchCakeRoute("x", answer(404, {}), "http://api")).toBe(null);
    await expect(fetchCakeRoute("x", answer(500, {}), "http://api")).rejects.toThrow("500");
    await expect(fetchCakeRoute("x", answer(200, { nope: 1 }), "http://api")).rejects.toThrow();
    expect((await fetchCakeRoute("x", answer(200, body()), "http://api"))?.format).toBe("Duel");
  });
});

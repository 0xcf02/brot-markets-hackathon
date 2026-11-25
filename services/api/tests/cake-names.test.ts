/**
 * Purpose: a live kind 19 campaign's `cake` and `house_demo` on the read API (Sprint 49, lane qs and its fix round;
 *          src/team-labels.ts, campaign-of.ts, dto.ts), with no cluster: the real indexer's openings route over its fake
 *          chain is the API's source, read in the one request the team labels already make; the list, one campaign and
 *          the keyed API's campaigns carry the indexer's `cake` unchanged (a duel; an over/under with its line and
 *          epochs; an unverified content's nulls) and its `house_demo`; another kind, an opening the indexer does not
 *          have and an absent indexer carry `null` (`false` for the flag on another kind); a reused address carries the
 *          names only for its own opening (the same id with a later opening time, or the same second with another
 *          deadline, gives `null`: the address keeps its id, the Cake's deadline is the campaign's); a failing indexer
 *          keeps the last names. The check of the indexer's answer is cake-names-check.test.ts.
 * Version: 0.2.0 (Sprint 49's fix round: `house_demo`, the reused address as the chain can make it; 0.1.0)
 * Sprint:  49 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { ReaderKind, SubjectSource } from "@brot/sdk/read";

import { born, C, C0, CAKE, duel, f2, POOL_A, type Born } from "../../indexer/tests/cake-born";
import * as K from "../../indexer/tests/cake-chain";
import { ADDR, opened, txOf } from "../../indexer/tests/fake-chain";
import { keyedRead } from "../src/keyed/reads";
import { createHandler } from "../src/routes";
import { createTeamLabels } from "../src/team-labels";
import { cakeAt, itemAt, row, SNAP, snapOf, served, storeOf, type Served } from "./cake-names-kit";

const OTHER = txOf("h", 20, [opened(C0)]);

describe("a live kind 19 campaign's cake on the read API", () => {
  test("the list, one campaign and the keyed campaigns carry the indexer's names; one request, as before", async () => {
    const { get, calls, labels, indexerCake } = await served([born(duel), OTHER]);
    expect(indexerCake).toMatchObject({ format: "Duel", order_desc: true, line: null, epochs: null });
    expect(indexerCake!.subjects.map((s: { group: number }) => s.group)).toEqual([0, 1]);
    const list = await get<Served>("/api/v1/campaigns");
    expect([cakeAt(list, C), cakeAt(list, C0)]).toEqual([indexerCake, null]);
    expect((await get<{ campaign: { cake: unknown } }>(`/api/v1/campaigns/${C}`)).campaign.cake).toEqual(indexerCake);
    expect(calls).toEqual(["/api/v1/openings?closed=false&limit=1000&offset=0"]);
    const keyed = keyedRead({ view: "campaigns", address: null }, new URL("http://api.test/x"), SNAP, labels, {});
    expect(cakeAt((await keyed.json()) as Served, C)).toEqual(indexerCake);
    // Every field the campaign had before is still there, the new ones last.
    expect(Object.keys(list.campaigns[0]!).slice(-3)).toEqual(["creator_is_team_from", "cake", "house_demo"]);
  });

  test("an over/under's line and epochs; an unverified content's nulls: served as the indexer says", async () => {
    const yielded = await served([born(f2(SubjectSource.StakePoolYield, [POOL_A], 250n))]);
    expect(cakeAt(await yielded.get<Served>("/api/v1/campaigns"), C)).toMatchObject({
      ...{ format: "OverUnder", line: { value: "250", unit: "bps" }, epochs: { start: "700", end: "702" } },
      subjects: [{ source: "StakePoolYield", field: 0, key: POOL_A, group: 0 }],
    });
    for (const o of [{ tamper: true }, { kept: false }] as Born[]) {
      const { get, indexerCake } = await served([born(duel, o)]);
      const cake = cakeAt(await get<Served>("/api/v1/campaigns"), C);
      expect(cake).toEqual(indexerCake);
      expect([cake!.order_desc, cake!.subjects.map((s: { group: null }) => s.group)]).toEqual([null, [null, null]]);
    }
  });

  test("null: the CakeCreated not indexed, the opening not indexed, the indexer off; the flag null with it", async () => {
    const lost = K.txWith("a", 10, [K.openedCake(C, CAKE)], [CAKE, C]);
    for (const txs of [[lost], [OTHER]]) {
      const item = itemAt(await (await served(txs)).get<Served>("/api/v1/campaigns"), C);
      expect([item.cake, item.house_demo]).toEqual([null, null]);
    }
    const off = createHandler(storeOf(SNAP), { corsOrigin: "*", cluster: "devnet", labels: createTeamLabels(null) });
    const list = (await (await off(new Request("http://api.test/api/v1/campaigns"))).json()) as Served;
    expect([cakeAt(list, C), itemAt(list, C).house_demo]).toEqual([null, null]);
  });

  test("a reused address keeps its id: only the same opening and deadline serve the names", async () => {
    const [same, later, other] = [
      snapOf([row(C, ReaderKind.CakeAnswer, CAKE)]),
      // The same id (the address derives from it) opened a minute later: the indexer still lists the old opening.
      snapOf([row(C, ReaderKind.CakeAnswer, CAKE, { opensAt: K.OPENS + 60n })]),
      // The same id in the same second, another question (the program makes the Cake's deadline the campaign's).
      snapOf([row(C, ReaderKind.CakeAnswer, CAKE, { deadlineAt: K.DEADLINE + 3_600n })]),
    ];
    for (const [snap, served19] of [
      [same, true],
      [later, false],
      [other, false],
    ] as const) {
      const item = itemAt(await (await served([born(duel)], snap)).get<Served>("/api/v1/campaigns"), C);
      expect([item.cake !== null, item.house_demo]).toEqual([served19, served19 ? false : null]);
    }
  });

  test("house_demo: the indexer's flag on a kind 19 campaign; false on another kind", async () => {
    for (const [flags, demo] of [
      [1, true],
      [0, false],
    ] as const) {
      const { get, indexerItem } = await served([born(duel, { flags }), OTHER]);
      expect(indexerItem!.house_demo).toBe(demo);
      const list = await get<Served>("/api/v1/campaigns");
      expect([itemAt(list, C).house_demo, itemAt(list, C0).house_demo]).toEqual([demo, false]);
      expect((await get<{ campaign: { house_demo: unknown } }>(`/api/v1/campaigns/${C}`)).campaign.house_demo).toBe(
        demo,
      );
    }
  });

  test("another kind never carries a cake, whatever the indexer says; a failing indexer keeps the last names", async () => {
    const asPrice = snapOf([row(C, ReaderKind.PriceTouch, ADDR(9))]);
    const wrong = await served([born(duel)], asPrice);
    expect(wrong.labels.cakeOf(C, 7n, K.OPENS)).not.toBeNull();
    const priced = itemAt(await wrong.get<Served>("/api/v1/campaigns"), C);
    expect([priced.cake, priced.house_demo]).toEqual([null, false]);
    const { labels, get, state, indexerCake } = await served([born(duel, { flags: 1 })]);
    state.status = 503;
    await labels.refresh();
    expect(labels.lastError()).toBe("IndexerStatus");
    const kept = itemAt(await get<Served>("/api/v1/campaigns"), C);
    expect([kept.cake, kept.house_demo]).toEqual([indexerCake, true]);
  });
});

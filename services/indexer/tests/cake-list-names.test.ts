/**
 * Purpose: kind 19's names on the indexer's list items (Sprint 49, lane qs; src/api/cake-names.ts), on the indexer's
 *          fake chain: a closed duel's item, the shared win's `campaign`, a wallet's row and an opening's item each
 *          carry `cake`, equal field by field to the naming part of the Cake route, also once the Cake is released; an
 *          over/under on pools carries its line in its unit and its epochs; kept bytes that do not rebuild the content
 *          hash, or none kept, leave the event's own facts (format, deadline, subjects) and serve `null` for each
 *          group, `order_desc`, the line and the epochs; an opening whose `CakeCreated` the file lacks serves `cake:
 *          null` and `house_demo: null`; every other kind `cake: null`, `house_demo: false`, with no Cake read at all;
 *          a wallet's row of a house demonstration says `house_demo: true`. Additive: each answer still parses with the
 *          SDK's schemas as they stand, and every field an item had keeps its value.
 * Version: 0.1.0
 * Sprint:  49 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { SettleMode, SubjectSource, type RpcTransaction } from "@brot/sdk/read";
import { ClosedCampaignsSchema, OpeningsSchema, WalletEntriesSchema } from "@brot/sdk/schemas";

import { cakeItemFields } from "../src/api/cake-names";
import { born, C, C0, CAKE, duel, f2, get, indexed, POOL_A, POOL_B, type Born } from "./cake-born";
import * as K from "./cake-chain";
import { ADDR, closed, finalized, opened, resolved, SIG, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const [B1, B2] = [ADDR(8), ADDR(9)];

/** A kind 19 opening won by B1 (YES 2 SOL against B2's NO 1 SOL), settled, closed and its Cake released. */
const won = (first: RpcTransaction) => [
  first,
  txOf("b", 11, [V.join(C, 1n, B1, 0, 2n * SOL, [2n * SOL, 0n]), V.join(C, 2n, B2, 1, SOL, [2n * SOL, SOL])]),
  K.txWith("c", 12, [K.cakeResolved(CAKE, C, 1n, 1), K.resolvedCake(C, 3n, 1)], [CAKE, C]),
  txOf("e", 13, [finalized(C, 4n, SettleMode.Split)]),
  txOf("d", 14, [V.entrySettled(C, 5n, B1, 29n * (SOL / 10n), SettleMode.Split)]),
  txOf("f", 15, [closed(C, 6n)]),
  K.txWith("g", 16, [K.cakeReleased(CAKE)], [CAKE]),
];
/** Another kind's opening, entered by B1 and closed. */
const OTHER = [
  txOf("h", 20, [opened(C0), V.join(C0, 1n, B1, 0, SOL, [SOL, 0n])]),
  txOf("i", 21, [resolved(C0, 2n, 1), finalized(C0, 3n, SettleMode.Refund), closed(C0, 4n)]),
];

/** The naming part of the Cake route's answer: what a list item's `cake` must equal. */
const named = (route: Record<string, any>) => ({
  ...{ format: route.format, deadline_at: route.deadline_at },
  subjects: route.subjects.map((s: Record<string, unknown>) => ({
    ...{ source: s.source, field: s.field, key: s.key, group: s.group },
  })),
  ...{ order_desc: route.order_desc, line: route.line, epochs: route.epochs },
});
const itemOf = (body: Record<string, any>, at: string) =>
  body.items.find((i: { campaign: string }) => i.campaign === at);

describe("kind 19's names on the list items", () => {
  test("a closed duel: the closed item, the shared win, the wallet's row and the opening carry the route's names", async () => {
    const store = await indexed([...won(born(duel)), ...OTHER]);
    const route = await get(store, `/api/v1/campaigns/${C}/cake?opening=1`);
    const cake = named(route);
    expect(cake).toEqual({
      ...{ format: "Duel", deadline_at: K.DEADLINE.toString() },
      subjects: [0, 1].map((group) => ({
        ...{ source: "PythPrice", field: 0, key: route.subjects[group].key, group },
      })),
      ...{ order_desc: true, line: null, epochs: null },
    });
    expect(route.released).toBe(true);

    const closedBody = await get(store, "/api/v1/closed-campaigns");
    expect(ClosedCampaignsSchema.parse(closedBody).items).toHaveLength(2);
    expect(itemOf(closedBody, C)).toMatchObject({ kind: "CakeAnswer", outcome: "Yes", house_demo: false, cake });
    expect(itemOf(closedBody, C0)).toMatchObject({ kind: "PriceTouch", house_demo: false, cake: null });

    const win = await get(store, `/api/v1/wins/${SIG("d")}.0.0`);
    expect(win.campaign).toEqual(itemOf(closedBody, C));

    const wallet = await get(store, `/api/v1/wallets/${B1}/entries`);
    expect(WalletEntriesSchema.parse(wallet).items).toHaveLength(2);
    expect(itemOf(wallet, C)).toMatchObject({ kind: "CakeAnswer", yes: String(2n * SOL), house_demo: false, cake });
    expect(itemOf(wallet, C0)).toMatchObject({ kind: "PriceTouch", house_demo: false, cake: null });

    const openings = await get(store, "/api/v1/openings");
    expect(OpeningsSchema.parse(openings).items).toHaveLength(2);
    expect([itemOf(openings, C).cake, itemOf(openings, C0).cake]).toEqual([cake, null]);
  });

  test("a live over/under on pools: the line in its unit and the epochs, on the opening and the wallet's row", async () => {
    for (const [source, pools, line, unit] of [
      [SubjectSource.StakePoolYield, [POOL_A], 250n, "bps"],
      [SubjectSource.StakePoolSize, [POOL_A, POOL_B], -5_000_000_000n, "lamports"],
    ] as const) {
      const live = [born(f2(source, [...pools], line)), txOf("b", 11, [V.join(C, 1n, B1, 1, SOL, [0n, SOL])])];
      const store = await indexed(live);
      const cake = named(await get(store, `/api/v1/campaigns/${C}/cake`));
      expect(cake).toMatchObject({ format: "OverUnder", order_desc: false, line: { value: line.toString(), unit } });
      expect(cake.epochs).toEqual({ start: "700", end: "702" });
      expect(cake.subjects.map((s: { key: string; group: number }) => [s.key, s.group])).toEqual(
        pools.map((p) => [p, 0]),
      );
      const openings = await get(store, "/api/v1/openings?closed=false");
      expect(openings.items.map((i: { cake: unknown }) => i.cake)).toEqual([cake]);
      expect(itemOf(await get(store, `/api/v1/wallets/${B1}/entries`), C)).toMatchObject({ house_demo: false, cake });
      expect((await get(store, "/api/v1/closed-campaigns")).items).toEqual([]);
    }
  });

  test("bytes that do not rebuild the hash, or none kept: the event's own facts, null for the content's", async () => {
    for (const o of [{ tamper: true }, { kept: false }] as Born[]) {
      const store = await indexed(won(born(duel, o)));
      const { cake } = itemOf(await get(store, "/api/v1/closed-campaigns"), C);
      expect(cake).toMatchObject({ format: "Duel", deadline_at: K.DEADLINE.toString(), order_desc: null });
      expect([cake.line, cake.epochs]).toEqual([null, null]);
      expect(cake.subjects.map((s: { source: string; group: null }) => [s.source, s.group])).toEqual([
        ["PythPrice", null],
        ["PythPrice", null],
      ]);
      expect(cake).toEqual(named(await get(store, `/api/v1/campaigns/${C}/cake`)));
      expect(itemOf(await get(store, `/api/v1/wallets/${B1}/entries`), C).cake).toEqual(cake);
    }
  });

  test("an opening whose CakeCreated the file lacks: cake null and house_demo null, on every list", async () => {
    const lost = K.txWith("a", 10, [K.openedCake(C, CAKE)], [CAKE, C]);
    const store = await indexed(won(lost));
    const unknown = { house_demo: null, cake: null };
    expect(itemOf(await get(store, "/api/v1/closed-campaigns"), C)).toMatchObject(unknown);
    expect(itemOf(await get(store, `/api/v1/wallets/${B1}/entries`), C)).toMatchObject(unknown);
    expect(itemOf(await get(store, "/api/v1/openings"), C).cake).toBeNull();
    expect((await get(store, `/api/v1/wins/${SIG("d")}.0.0`)).campaign).toMatchObject(unknown);
  });

  test("a house demonstration: the wallet's row says so, and still carries its names", async () => {
    const store = await indexed(won(born(duel, { flags: 1 })));
    const row = itemOf(await get(store, `/api/v1/wallets/${B1}/entries`), C);
    expect(row.house_demo).toBe(true);
    expect(row.cake).toMatchObject({ format: "Duel", order_desc: true });
    expect(itemOf(await get(store, "/api/v1/closed-campaigns"), C)).toMatchObject({ house_demo: true });
  });

  test("another kind's row reads nothing: no query reaches the store", () => {
    const store = { db: null } as never;
    const row = { kind: "PriceTouch", metric_account: ADDR(9), address: C0, opening: 1 };
    expect(cakeItemFields(store, row)).toEqual({ house_demo: false, cake: null });
    expect(() => cakeItemFields(store, { ...row, kind: "CakeAnswer" })).toThrow();
  });
});

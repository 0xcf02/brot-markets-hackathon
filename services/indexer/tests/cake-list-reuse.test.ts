/**
 * Purpose: a campaign address opened twice (an id reused after a close) on the indexer's lists (Sprint 49's fix
 *          round, lane qs; coordinator L5; src/api/cake-names.ts): the two openings share their address, their id and
 *          their opening minute, and each item of the closed list, of the openings and of a wallet's rows names its
 *          own question: the first opening's duel on opening 1, the second's over/under on opening 2. While the second
 *          opening's `CakeCreated` is not indexed (its own transaction, the indexer behind), its item is `null`, never
 *          the first opening's names.
 * Version: 0.1.0
 * Sprint:  49 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { SettleMode, SubjectSource } from "@brot/sdk/read";

import { born, C, CAKE, duel, f2, get, indexed, POOL_A, POOL_B } from "./cake-born";
import * as K from "./cake-chain";
import { B1, won } from "./cake-won";
import { closed, finalized, SOL, txOf } from "./fake-chain";
import * as V from "./fake-chain-v5";

const LINE = 7_000_000_000n;
const line = f2(SubjectSource.StakePoolSize, [POOL_A, POOL_B], LINE);
/** The second opening of the address, entered by B1 and closed, its Cake released (the first is `won`). */
const second = [
  born(line, { sig: "q", slot: 40 }),
  txOf("r", 41, [V.join(C, 1n, B1, 1, SOL, [0n, SOL])]),
  K.txWith("s", 42, [K.cakeResolved(CAKE, C, 1n, 2), K.resolvedCake(C, 2n, 2)], [CAKE, C]),
  txOf("t", 43, [finalized(C, 3n, SettleMode.Refund), closed(C, 4n)]),
  K.txWith("u", 44, [K.cakeReleased(CAKE)], [CAKE]),
];
const at = (body: Record<string, any>, opening: number) =>
  body.items.find((i: { campaign: string; opening: number }) => i.campaign === C && i.opening === opening);

describe("two openings of one address on the lists", () => {
  test("the closed list, the openings and the wallet's rows each name their own question", async () => {
    const store = await indexed([...won(born(duel)), ...second]);
    const names = {
      1: { format: "Duel", order_desc: true, line: null },
      2: { format: "OverUnder", line: { value: LINE.toString(), unit: "lamports" } },
    };
    for (const path of ["/api/v1/closed-campaigns", "/api/v1/openings", `/api/v1/wallets/${B1}/entries`]) {
      const body = await get(store, path);
      for (const opening of [1, 2] as const) {
        const item = at(body, opening);
        expect([path, opening, item?.cake]).toEqual([path, opening, expect.objectContaining(names[opening])]);
      }
    }
    const wallet = await get(store, `/api/v1/wallets/${B1}/entries`);
    expect(at(wallet, 2).cake.epochs).toEqual({ start: "700", end: "702" });
    expect(at(wallet, 1).cake.epochs).toBeNull();
  });

  test("each opening's house flag is its own on every list: a demonstration, then a plain question (Sprint 50, I3)", async () => {
    // The first opening's Cake carries the house-demonstration flag (1), the second's does not.
    const store = await indexed([...won(born(duel, { flags: 1 })), ...second]);
    for (const path of ["/api/v1/closed-campaigns", "/api/v1/openings", `/api/v1/wallets/${B1}/entries`]) {
      const body = await get(store, path);
      expect([path, at(body, 1).house_demo, at(body, 2).house_demo]).toEqual([path, true, false]);
    }
    // And the other way round: a plain first opening, then a demonstration at the same address, id and minute.
    const flipped = await indexed([
      ...won(born(duel)),
      ...second.map((tx, i) => (i === 0 ? born(line, { sig: "q", slot: 40, flags: 1 }) : tx)),
    ]);
    for (const path of ["/api/v1/closed-campaigns", `/api/v1/wallets/${B1}/entries`]) {
      const body = await get(flipped, path);
      expect([path, at(body, 1).house_demo, at(body, 2).house_demo]).toEqual([path, false, true]);
    }
  });

  test("the second CakeCreated not indexed yet: its item is null on every list, never the first's names", async () => {
    const [create, open] = [second[0]!, K.txWith("Q", 40, [K.openedCake(C, CAKE)], [CAKE, C])];
    void create; // its own transaction: the indexer has read the opening only
    const store = await indexed([...won(born(duel)), open, txOf("r", 41, [V.join(C, 1n, B1, 1, SOL, [0n, SOL])])]);
    for (const path of ["/api/v1/openings", `/api/v1/wallets/${B1}/entries`]) {
      const item = at(await get(store, path), 2);
      expect([path, item.cake, item.house_demo]).toEqual([path, null, null]);
    }
    expect(at(await get(store, "/api/v1/openings"), 1).cake).toMatchObject({ format: "Duel" });
  });
});

/**
 * Purpose: a pot address's openings are kept apart and projected one at a time (Sprint 50, lane qs, the fix round: red team
 *          RT-2, RT-5 and RT-6, diff audit M4, coordinator M5), in memory, no cluster. An event after an opening's close with
 *          no `PotOpened` between (the second opening's, skipped after its tries ran out) is a gap, the address is listed
 *          again, and it is never folded into the closed opening before it: that opening's row, wallet rows and Crumbs
 *          rows do not move. A pot voided after its Cake named a winner (the team's void, the backstop's refund) names no
 *          winner anywhere, `result` included. A write projects only the opening its events belong to: the rows read of
 *          the events table do not grow with five past openings. Each fails at 295de9d2.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode, VoidReason } from "@brot/sdk/read";

import { openStore } from "../src/db/store";
import { gapIn, relistable } from "../src/gaps";
import { createIngest } from "../src/ingest";
import { projectPot } from "../src/project-pot";
import { get, indexed } from "./cake-born";
import { noLive, scripted } from "./fake-chain";
import * as P from "./pot-chain";
import { CAKE, life, T } from "./pot-life";

type Indexed = Awaited<ReturnType<typeof indexed>>;
const crumbs = (store: Indexed) =>
  store.db
    .query("SELECT baker, opening, losing_lamports, state, reason FROM crumbs_inputs WHERE campaign = ? ORDER BY baker")
    .all(P.POT);

describe("a re-opening whose PotOpened is missing", () => {
  test("is a gap and is never folded into the closed opening before it", async () => {
    const first = life("closed");
    const clean = await indexed(first);
    const before = await get(clean, `/api/v1/pots/${P.POT}`);
    const walletBefore = await get(clean, `/api/v1/wallets/${P.BAKER_B}/pot-entries`);
    const stray = [
      P.landed("B", 61, [P.joined(1n, P.BAKER_B, 1, 5n * P.SOL)], [P.POT, CAKE]),
      P.landed("C", 62, [P.joined(2n, P.BAKER_A, 0, 7n * P.SOL)], [P.POT, CAKE]),
    ];
    const store = await indexed([...first, ...stray]);
    expect(gapIn(store, P.POT)).toBe(true);
    expect(relistable(store, P.POT)).toBe(true); // a listing of the address's signatures may find the missing opening
    const after = await get(store, `/api/v1/pots/${P.POT}`);
    expect([after.opening, after.phase, after.pools]).toEqual([1, "closed", before.pools]);
    expect((await get(store, "/api/v1/pots")).items.length).toBe(1);
    expect(crumbs(store)).toEqual(crumbs(clean));
    expect(await get(store, `/api/v1/wallets/${P.BAKER_B}/pot-entries`)).toEqual({
      ...walletBefore,
      as_of_slot: expect.anything(),
      chain_time: expect.anything(),
    });
  });

  test("the missing PotOpened arriving closes the gap: two openings, each with its own books", async () => {
    const second = [
      P.opening(P.askF4, CAKE, { sig: "A", slot: 60 }),
      P.landed("B", 61, [P.joined(1n, P.BAKER_B, 1, 5n * P.SOL)], [P.POT, CAKE]),
    ];
    const store = await indexed([...life("closed"), ...second]);
    expect(gapIn(store, P.POT)).toBe(false);
    const list = await get(store, "/api/v1/pots");
    expect(list.items.map((i: any) => [i.opening, i.phase])).toEqual([
      [1, "closed"],
      [2, "open"],
    ]);
  });
});

describe("a voided pot names no winner", () => {
  const at = (n: number, ...events: Parameters<typeof P.landed>[2]) =>
    P.landed(String.fromCharCode(98 + n), 11 + n, events, [P.POT, CAKE]);

  test("a team's void after the Cake named a winner: winners [], the reason, in the result too", async () => {
    const voided = {
      name: "PotVoided",
      data: {
        ...{ pot: P.POT, seq: 8n, signer: P.SPONSOR, voidReason: VoidReason.TeamHouseFailure },
        noteHash: new Uint8Array(32),
      },
    };
    const store = await indexed([...life("resolved"), at(20, voided as never)]);
    const body = await get(store, `/api/v1/pots/${P.POT}`);
    expect(body).toMatchObject({ winners: [], void_reason: "TeamHouseFailure" });
    expect(body.result).toMatchObject({ state: "Void", winners: [], void_reason: "TeamHouseFailure" });
  });

  test("the backstop's refund of a resolved pot: the same", async () => {
    const refund = P.finalized(8n, PotSettleMode.Refund, 0, { voidReason: VoidReason.MissedWindow, backstop: true });
    const body = await get(await indexed([...life("resolved"), at(20, refund)]), `/api/v1/pots/${P.POT}`);
    expect(body).toMatchObject({ winners: [], void_reason: "MissedWindow" });
    expect(body.result).toMatchObject({ state: "Void", winners: [], void_reason: "MissedWindow" });
  });

  test("a pot that was not voided keeps its Cake's winners in the result", async () => {
    const body = await get(await indexed(life("resolved")), `/api/v1/pots/${P.POT}`);
    expect(body.result).toMatchObject({ state: "Resolved", winners: [1], void_reason: null });
  });
});

/** Counts the rows the projection reads of the events table (the queries that select the stored event whole). */
function eventRowsRead(store: Indexed) {
  let rows = 0;
  const query = store.db.query.bind(store.db) as (sql: string) => any;
  (store.db as any).query = (sql: string) =>
    new Proxy(query(sql), {
      get(target, prop) {
        if (prop === "all")
          return (...args: unknown[]) => {
            const found = target.all(...args) as unknown[];
            if (/\braw\b/.test(sql)) rows += found.length;
            return found;
          };
        const value = target[prop];
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  return () => rows;
}

describe("a write projects only its own opening", () => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  /** `past` closed openings of three events each, then a current one with `joins` joins and ten more transactions. */
  const world = (past: number, joins: number) => {
    const txs = [];
    for (let k = 0; k < past; k++) {
      const [a, b, c] = [letters[3 * k]!, letters[3 * k + 1]!, letters[3 * k + 2]!];
      txs.push(P.opening(P.askF4, CAKE, { sig: a, slot: 20 + 3 * k }));
      txs.push(P.landed(b, 21 + 3 * k, [P.joined(1n, T.A, 1, P.SOL)], [P.POT, CAKE]));
      txs.push(P.landed(c, 22 + 3 * k, [P.closedPot(2n)], [P.POT, CAKE]));
    }
    txs.push(P.opening(P.askF4, CAKE, { sig: "a", slot: 100 }));
    const many = Array.from({ length: joins }, (_, i) => P.joined(BigInt(i + 1), T.A, 1, 1_000_000n, { index: i }));
    txs.push(P.landed("b", 101, many, [P.POT, CAKE]));
    for (let i = 0; i < 10; i++)
      txs.push(
        P.landed(
          String.fromCharCode(99 + i),
          102 + i,
          [P.joined(BigInt(joins + 1 + i), T.B, 0, 1_000_000n)],
          [P.POT, CAKE],
        ),
      );
    return txs;
  };

  test("the events read at 2,000 joins do not grow with five past openings", async () => {
    const reads: number[] = [];
    for (const past of [0, 5]) {
      const store = openStore(":memory:");
      const read = eventRowsRead(store);
      await createIngest(scripted({ txs: world(past, 2_000) }).rpc, store, { readLive: noLive }).refresh();
      reads.push(read());
    }
    // Five past openings cost their own writes (about nine rows each) and nothing more: the ten later transactions
    // read none of them (at 295de9d2 each re-read all fifteen, 150 rows more).
    expect(reads[1]! - reads[0]!).toBeLessThanOrEqual(5 * 10);
  }, 120_000);

  test("the rows of an earlier opening are left alone by a write to a later one", async () => {
    const store = await indexed(world(2, 3));
    store.db.run("UPDATE pots SET wallets = 99 WHERE pot = ? AND opening = 1", [P.POT]);
    store.tx(() => projectPot(store, P.POT, "devnet", { slot: 105, ord: 0 }));
    const rows = store.db.query("SELECT opening, wallets FROM pots WHERE pot = ? ORDER BY opening").all(P.POT);
    expect(rows).toEqual([
      { opening: 1, wallets: 99 }, // not rewritten
      { opening: 2, wallets: 1 },
      { opening: 3, wallets: 2 },
    ]);
  });
});

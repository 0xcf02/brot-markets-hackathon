/**
 * Purpose: a wallet's pot rows and a shared win say only what the chain says (Sprint 50, lane qs, the fix round: coordinator
 *          M6 and L2, diff audit L1, L2 and L9, red team L2 to L4), in memory, no cluster. A wallet's row serves the
 *          settlement key a shared win is named by; a hedger's losing entry is a 404 though the wallet's net is positive;
 *          the win is the opening its key belongs to (a pot opened again at the address does not confuse it); a row of an
 *          incomplete opening serves no net and shares no win; a voucher-funded stake is marked and counted alike by both
 *          routes; one bad stored row is one null item, never a failed page; the wallet's pages are cut in SQL; and the
 *          widest page of the route stays under the read API's cap. Each fails at 295de9d2.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import { PotSettleMode } from "@brot/sdk/read";

import { INDEXER_MAX_BYTES } from "../../api/src/indexer-proxy";
import { get, indexed } from "./cake-born";
import { SIG } from "./fake-chain";
import * as P from "./pot-chain";
import { CAKE, life, T } from "./pot-life";

const [A, B] = [T.A, T.B];
const rec = (i: number, time: bigint) => ({ i, value: 1_000n * BigInt(i + 1), time, slot: 100n, exponent: -8 });

/** The opening, the joins given, both records and the Cake's result (answer 1 wins): seq 0 to `joins.length + 3`. */
function toResolved(joins: [string, number, bigint, Record<string, unknown>?][]) {
  const at = (i: number, ...events: Parameters<typeof P.landed>[2]) =>
    P.landed(String.fromCharCode(98 + i), 11 + i, events, [P.POT, CAKE]);
  const txs = [P.opening(P.askF4, CAKE, {})];
  joins.forEach(([baker, answer, amount, over], i) =>
    txs.push(at(i, P.joined(BigInt(i + 1), baker, answer, amount, { index: i, ...over }))),
  );
  const n = joins.length;
  txs.push(at(n, P.recorded(CAKE, BigInt(n + 1), 0, [rec(0, P.OPENS), rec(1, P.OPENS), rec(2, P.OPENS)])));
  txs.push(at(n + 1, P.recorded(CAKE, BigInt(n + 2), 1, [rec(0, P.DEADLINE), rec(1, P.DEADLINE), rec(2, P.DEADLINE)])));
  txs.push(at(n + 2, P.resolvedCake(CAKE, BigInt(n + 3), 0b10)));
  return { txs, at, next: n + 3 };
}

describe("a shared win", () => {
  test("a hedger's LOSING entry is a 404 though the wallet's net is positive; the winning entry's key answers", async () => {
    const { txs, at, next } = toResolved([
      [A, 1, 2n * P.SOL],
      [A, 0, P.SOL / 2n],
      [B, 3, P.SOL],
    ]);
    let seq = BigInt(next);
    txs.push(at(6, P.confirmed(seq++), P.finalized(seq++, PotSettleMode.Split, 0b10)));
    txs.push(
      at(7, P.entrySettled(seq++, A, 1, 3_200_000_000n, 2n * P.SOL), P.entrySettled(seq++, A, 0, 0n, P.SOL / 2n)),
    );
    txs.push(at(8, P.entrySettled(seq++, B, 3, 0n, P.SOL), P.feeCollected(seq++, 100_000_000n)));
    txs.push(at(9, P.shareSettled(seq++, 10_000_000n), P.prizeSettled(seq++, 4n * P.SOL)));
    txs.push(at(10, P.closedPot(seq++)));
    const store = await indexed(txs);
    const sig = SIG(String.fromCharCode(98 + 7));
    expect((await get(store, `/api/v1/pot-wins/${sig}.0.1`)).error.code).toBe("not_found");
    expect(await get(store, `/api/v1/pot-wins/${sig}.0.0`)).toMatchObject({
      answer: 1,
      back: { amount: "3200000000" },
    });
    // The key the site needs is on the wallet's row, per answer.
    const row = (await get(store, `/api/v1/wallets/${A}/pot-entries`)).items[0];
    expect(row.answers.map((x: { answer: number; settlement: string }) => [x.answer, x.settlement])).toEqual([
      [0, `${sig}.0.1`],
      [1, `${sig}.0.0`],
    ]);
  });

  test("the win belongs to the opening its key names, though the address was opened again in the same slot range", async () => {
    const second = [
      P.opening(P.askF4, CAKE, { sig: "A", slot: 20 }),
      P.landed("B", 21, [P.joined(1n, A, 1, P.SOL)], [P.POT, CAKE]),
    ];
    const store = await indexed([...life(), ...second]);
    const win = await get(store, `/api/v1/pot-wins/${SIG("j")}.0.0`);
    expect(win.pot).toMatchObject({ opening: 1, phase: "closed" }); // never opening 2, which opened at slot 20 > 18
  });

  test("an incomplete opening serves no net and shares no win", async () => {
    const hole = life().filter((_, i) => i !== 5); // the Cake's baseline record, seq 5
    const store = await indexed(hole);
    const row = (await get(store, `/api/v1/wallets/${A}/pot-entries`)).items[0];
    expect([row.complete, row.net]).toEqual([false, null]);
    expect(row.answers.every((x: { net: string | null }) => x.net === null)).toBe(true);
    expect((await get(store, `/api/v1/pot-wins/${SIG("j")}.0.0`)).error.code).toBe("not_found");
  });

  test("a voucher-funded stake is marked, and both routes count only the wallet's own money", async () => {
    // A: 1 SOL from a voucher and 0.5 of its own, both on the winning answer, paid 1.4 SOL: it made 0.9 of its 0.5.
    const { txs, at, next } = toResolved([
      [A, 1, P.SOL, { flags: 4 }],
      [A, 1, P.SOL / 2n],
    ]);
    let seq = BigInt(next);
    txs.push(at(6, P.confirmed(seq++), P.finalized(seq++, PotSettleMode.Split, 0b10)));
    txs.push(at(7, P.entrySettled(seq++, A, 1, 1_400_000_000n, P.SOL + P.SOL / 2n), P.feeCollected(seq++, 1n)));
    txs.push(at(8, P.shareSettled(seq++, 1n), P.prizeSettled(seq++, P.SOL)));
    txs.push(at(9, P.closedPot(seq++)));
    const store = await indexed(txs);
    const row = (await get(store, `/api/v1/wallets/${A}/pot-entries`)).items[0];
    expect(row.answers[0]).toMatchObject({ amount: "1500000000", voucher: "1000000000" });
    expect([row.put_in, row.received, row.net]).toEqual(["500000000", "1400000000", "900000000"]);
    const win = await get(store, `/api/v1/pot-wins/${SIG(String.fromCharCode(98 + 7))}.0.0`);
    expect(win.put).toEqual({ amount: "500000000", turbo: "0", voucher: "1000000000" }); // the wallet's own money, apart
    expect(win.back.amount).toBe("1400000000");
  });
});

describe("one bad stored row and the widest page", () => {
  test("a row whose JSON does not parse is one null item on a list and on a wallet's page, never a 500", async () => {
    const store = await indexed(life());
    store.db.run("UPDATE pots SET names = '{not json' WHERE pot = ?", [P.POT]);
    const list = await get(store, "/api/v1/pots");
    expect([list.items, list.total]).toEqual([[null], 1]);
    const page = await get(store, `/api/v1/wallets/${A}/pot-entries`);
    expect(page.items).toEqual([null]);
  });

  test("a page is cut in SQL: two openings, limit 1, the cursor leads to the older one", async () => {
    const second = [
      P.opening(P.askF4, CAKE, { sig: "A", slot: 60 }),
      P.landed("B", 61, [P.joined(1n, A, 1, P.SOL)], [P.POT, CAKE]),
    ];
    const store = await indexed([...life(), ...second]);
    const path = `/api/v1/wallets/${A}/pot-entries`;
    const first = await get(store, `${path}?limit=1`);
    expect([first.items.length, first.items[0].opening]).toEqual([1, 2]);
    const older = await get(store, `${path}?limit=1&before=${encodeURIComponent(first.next_before)}`);
    expect([older.items[0].opening, older.next_before]).toEqual([1, null]);
  });

  test("the widest page (150 rows of ten-subject, eight-answer pots, every number at its widest) fits the read API's cap", async () => {
    const store = await indexed(life());
    const path = `/api/v1/wallets/${A}/pot-entries`;
    const one = await get(store, path);
    const [row] = one.items;
    const MAX = "18446744073709551615";
    const key = "ab".repeat(32);
    const wide = {
      ...row,
      ...{ opening: 1_000_000, put_in: MAX, received: MAX, net: `-${MAX}`, first_slot: MAX, last_slot: MAX },
      winners: [0, 1, 2, 3, 4, 5, 6, 7],
      answers: Array.from({ length: 8 }, (_, answer) => ({
        ...{ answer, amount: MAX, turbo: MAX, joins: 999_999, paid: MAX, turbo_paid: MAX },
        ...{ net: `-${MAX}`, voucher: MAX, settlement: `${SIG("j")}.255.255` },
      })),
      names: {
        ...row.names,
        subjects: Array.from({ length: 10 }, (_, i) => ({ source: "PythPrice", field: i, key, group: i % 2 })),
        answers: Array.from({ length: 8 }, (_, index) => ({
          ...{ index, kind: "range", subject: null },
          ...{ low: MAX, high: MAX },
        })),
      },
    };
    const bytes = new TextEncoder().encode(
      JSON.stringify({ ...one, items: Array.from({ length: 150 }, () => wide) }),
    ).length;
    console.log(`a 150-row page of pot rows: ${bytes} bytes of ${INDEXER_MAX_BYTES}`);
    expect(bytes).toBeLessThan(INDEXER_MAX_BYTES);
    expect((await get(store, `${path}?limit=150`)).items).toHaveLength(1);
    expect((await get(store, `${path}?limit=151`)).error.code).toBe("bad_parameter");
  });
});

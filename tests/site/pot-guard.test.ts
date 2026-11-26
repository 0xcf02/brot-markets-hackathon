/**
 * Purpose: the pot join's retry guard across a reload (A-9; Sprint 50 and its fix round, privacy M1 and L2): the entry total a
 *          join was signed against is saved, as a record of state and time, per program, wallet, pot, OPENING and answer before
 *          the wallet sees the transaction, read back after the page is closed and opened, kept apart for another wallet, pot,
 *          opening or answer, dropped on a landing and on a refusal in the wallet, kept (a day) after a watch that ended unseen,
 *          and pruned a day after it was saved, with any record that does not read; a store that fails, or holds an odd value,
 *          leaves no guard and never throws. Needs no binary. Filter: `bun test tests/ -t "the pot join's retry guard"`.
 * Version: 0.2.0 (the fix round)
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import {
  clearTotal,
  JOIN_PREFIX,
  joinKey,
  KEEP_JOIN_MS,
  prunePotRecords,
  saveTotal,
  savedTotal,
  type JoinKey,
  type KeyValueStore,
} from "../../app/features/pot/guard";

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    size: () => map.size,
  };
};
const broken: KeyValueStore = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};
const K: JoinKey = { wallet: "w1", pot: "p1", opening: "100", answer: 2 };

describe("the pot join's retry guard", () => {
  test("a total saved before signing is there after a reload, apart for another wallet, pot, opening or answer, and gone on a landing", () => {
    const store = memory();
    expect(savedTotal(store, K)).toBeUndefined();
    saveTotal(store, K, 3_000_000_000n);
    // A reload is a new reader of the same store.
    expect(savedTotal(store, K)).toBe(3_000_000_000n);
    expect(
      [{ wallet: "w2" }, { pot: "p2" }, { answer: 3 }, { opening: "200" }].map((o) =>
        savedTotal(store, { ...K, ...o }),
      ),
    ).toEqual([undefined, undefined, undefined, undefined]);
    saveTotal(store, K, 0n);
    expect(savedTotal(store, K)).toBe(0n);
    clearTotal(store, K);
    expect([savedTotal(store, K), store.size()]).toEqual([undefined, 0]);
  });

  test("the record is state and time under a key of the program, the wallet, the pot, the opening and the answer", () => {
    const store = memory();
    saveTotal(store, K, 5n, "handed", 1_000);
    const key = joinKey(K);
    expect(key.startsWith(JOIN_PREFIX)).toBe(true);
    expect(key.endsWith(":w1:p1:100:2")).toBe(true);
    expect(JSON.parse(store.getItem(key)!)).toEqual({ v: 1, total: "5", state: "handed", savedAt: 1_000 });
    saveTotal(store, K, 5n, "expired", 2_000);
    expect(JSON.parse(store.getItem(key)!).state).toBe("expired");
    expect(savedTotal(store, K)).toBe(5n);
  });

  test("a record goes a day after it was saved, and one that does not read goes at once; a fresh one and others' keys stay", () => {
    const store = memory();
    saveTotal(store, K, 1n, "handed", 1_000);
    saveTotal(store, { ...K, answer: 3 }, 1n, "expired", 1_000 + KEEP_JOIN_MS);
    store.setItem(`${JOIN_PREFIX}old-format`, "123");
    store.setItem("brot-pending-entry:x", "{}");
    prunePotRecords(store, 1_000 + KEEP_JOIN_MS + 1);
    expect(savedTotal(store, K)).toBeUndefined();
    expect(savedTotal(store, { ...K, answer: 3 })).toBe(1n);
    expect([store.getItem(`${JOIN_PREFIX}old-format`), store.getItem("brot-pending-entry:x")]).toEqual([null, "{}"]);
    expect(() => prunePotRecords(null, 1)).not.toThrow();
  });

  test("no store, a store that throws or an odd value leaves no guard and throws nothing", () => {
    for (const store of [null, broken]) {
      expect(() => saveTotal(store, K, 1n)).not.toThrow();
      expect(savedTotal(store, K)).toBeUndefined();
      expect(() => clearTotal(store, K)).not.toThrow();
    }
    const odd = memory();
    for (const value of ["", "-1", "1.5", "abc", "9".repeat(30), '{"v":1,"total":"x","state":"handed","savedAt":1}']) {
      odd.setItem(joinKey(K), value);
      expect([value, savedTotal(odd, K)]).toEqual([value, undefined]);
    }
  });
});

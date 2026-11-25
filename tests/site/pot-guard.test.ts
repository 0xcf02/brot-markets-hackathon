/**
 * Purpose: the pot join's retry guard across a reload (A-9; Sprint 50): the entry total a join was signed against is saved per
 *          wallet, pot and answer before the wallet sees the transaction, read back after the page is closed and opened, kept
 *          apart for another wallet, pot or answer, and dropped on a landing; a store that fails, or holds an odd value, leaves
 *          no guard and never throws. Needs no binary. Filter: `bun test tests/ -t "the pot join's retry guard"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import { clearTotal, saveTotal, savedTotal, type KeyValueStore } from "../../app/features/pot/guard";

const memory = (): KeyValueStore & { size: () => number } => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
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

describe("the pot join's retry guard", () => {
  test("a total saved before signing is there after a reload, apart for another wallet, pot or answer, and gone on a landing", () => {
    const store = memory();
    expect(savedTotal(store, "w1", "p1", 2)).toBeUndefined();
    saveTotal(store, "w1", "p1", 2, 3_000_000_000n);
    // A reload is a new reader of the same store.
    expect(savedTotal(store, "w1", "p1", 2)).toBe(3_000_000_000n);
    expect([
      savedTotal(store, "w2", "p1", 2),
      savedTotal(store, "w1", "p2", 2),
      savedTotal(store, "w1", "p1", 3),
    ]).toEqual([undefined, undefined, undefined]);
    saveTotal(store, "w1", "p1", 2, 0n);
    expect(savedTotal(store, "w1", "p1", 2)).toBe(0n);
    clearTotal(store, "w1", "p1", 2);
    expect([savedTotal(store, "w1", "p1", 2), store.size()]).toEqual([undefined, 0]);
  });

  test("no store, a store that throws or an odd value leaves no guard and throws nothing", () => {
    for (const store of [null, broken]) {
      expect(() => saveTotal(store, "w", "p", 0, 1n)).not.toThrow();
      expect(savedTotal(store, "w", "p", 0)).toBeUndefined();
      expect(() => clearTotal(store, "w", "p", 0)).not.toThrow();
    }
    const odd = memory();
    for (const value of ["", "-1", "1.5", "abc", "9".repeat(30)]) {
      odd.setItem("brot:pot-join:w:p:0", value);
      expect([value, savedTotal(odd, "w", "p", 0)]).toEqual([value, undefined]);
    }
  });
});

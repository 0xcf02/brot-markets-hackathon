/**
 * Purpose: the SDK's question key (V5-PROGRAM-SPEC section 5.9) against two oracles: its pure-TypeScript SHA-256 against
 *          node's on the standard vectors and on random lengths, and `questionKey` against the kit's own
 *          `questionKeyOf` (tests/brot/question.ts, node's SHA-256) on random questions and grids, with the key the
 *          Rust test pins (programs/brot-markets/tests/open_v5_rules.rs) as the third; the grid rounds down as the
 *          program's `rem_euclid` does, a zero grid included.
 * Version: 0.0.1
 * Sprint:  24 (core rules)
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { getAddressDecoder } from "@solana/kit";

import { bytesToHex, deadlineOnGrid, questionKey, sha256 } from "@brot/sdk/read";

import { questionKeyOf } from "../brot/question";

/** A deterministic generator (the vectors' LCG), so a failure names a case that comes back. */
function lcg(seed: bigint) {
  let state = seed;
  return (below: bigint) => {
    state = (state * 6_364_136_223_846_793_005n + 1_442_695_040_888_963_407n) % 2n ** 64n;
    return state % below;
  };
}

const node = (bytes: Uint8Array) => new Uint8Array(createHash("sha256").update(bytes).digest());

describe("the question key", () => {
  test("SHA-256: the standard vectors, and node's digest on every length from 0 to 300 bytes", () => {
    const text = (s: string) => bytesToHex(sha256(new TextEncoder().encode(s)));
    expect(text("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(text("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(text("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
    const next = lcg(24n);
    for (let length = 0; length <= 300; length++) {
      const bytes = Uint8Array.from({ length }, () => Number(next(256n)));
      expect([length, bytesToHex(sha256(bytes))]).toEqual([length, bytesToHex(node(bytes))]);
    }
  });

  test("the key the Rust test pins: a BTC/USD-shaped question at 300 s", () => {
    const question = {
      kind: 0,
      direction: 0,
      metricAccount: getAddressDecoder().decode(new Uint8Array(32).fill(3)),
      target: 25_000_000_000n,
      deadlineAt: 1_791_220_000n,
      epoch: 0n,
      currency: 0,
    };
    const pinned = "40478a6875cdc0f756005ac8c66dacf27bd7c7732bb8e60666f8891091f82ddd";
    expect(bytesToHex(questionKey(question, 300))).toBe(pinned);
    expect(bytesToHex(questionKeyOf({ ...question, metric: question.metricAccount }, 300))).toBe(pinned);
    // The same five minutes ask the same question; the next step does not.
    expect(bytesToHex(questionKey({ ...question, deadlineAt: 1_791_219_901n }, 300))).toBe(pinned);
    expect(bytesToHex(questionKey({ ...question, deadlineAt: 1_791_220_200n }, 300))).not.toBe(pinned);
  });

  test("the SDK's key is the kit's on 2,000 random questions and grids", () => {
    const next = lcg(5n);
    const signed = (bits: bigint) => next(2n ** bits) - 2n ** (bits - 1n);
    for (let i = 0; i < 2_000; i++) {
      const question = {
        kind: Number(next(6n)),
        direction: Number(next(2n)),
        metricAccount: getAddressDecoder().decode(Uint8Array.from({ length: 32 }, () => Number(next(256n)))),
        target: signed(127n),
        deadlineAt: signed(40n),
        epoch: next(2n ** 64n),
        currency: Number(next(2n)),
      };
      const grid = [1, 60, 300, 86_400, Number(next(86_400n)) + 1][i % 5];
      const kit = questionKeyOf({ ...question, metric: question.metricAccount }, grid);
      expect([i, bytesToHex(questionKey(question, grid))]).toEqual([i, bytesToHex(kit)]);
    }
  });

  test("the grid rounds down as rem_euclid does; a zero grid is MathOverflow", () => {
    expect(deadlineOnGrid(1_791_220_000n, 300)).toBe(1_791_219_900n);
    expect(deadlineOnGrid(1_791_219_900n, 300)).toBe(1_791_219_900n);
    expect(deadlineOnGrid(1_791_219_899n, 300)).toBe(1_791_219_600n);
    expect(deadlineOnGrid(-1n, 300)).toBe(-300n);
    expect(deadlineOnGrid(1_791_220_000n, 1)).toBe(1_791_220_000n);
    expect(() => deadlineOnGrid(5n, 0)).toThrow("MathOverflow");
  });
});

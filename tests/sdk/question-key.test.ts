/**
 * Purpose: the SDK's question key (V5-PROGRAM-SPEC section 5.9) against two oracles: its pure-TypeScript SHA-256 against
 *          node's on the standard vectors and on random lengths, and `questionKey` against the kit's own
 *          `questionKeyOf` (tests/brot/question.ts, node's SHA-256) on random questions and grids, with the key the
 *          Rust test pins (programs/brot-markets/tests/open_v5_rules.rs) as the third; the grid rounds down as the
 *          program's `rem_euclid` does, a zero grid included.
 * Version: 0.0.3 (Sprint 46: kind 10's key without the deadline, kinds 0 to 19 in the random comparison; 0.0.2,
 *          Sprint 24's review: the epoch kinds' key without the deadline, F-2)
 * Sprint:  24 (core rules); 46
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

  test("an epoch kind's key leaves out the deadline: the Rust test's pin, at any deadline (F-2, 2026-10-25)", () => {
    const metricAccount = getAddressDecoder().decode(new Uint8Array(32).fill(3));
    const pool = { kind: 3, direction: 0, metricAccount, target: 25_000_000_000n, epoch: 900n, currency: 0 };
    const pinned = "1a57958acc275ba3d66992e8c312e65813ee4481e163fac648fbbea465e070d1";
    for (const deadlineAt of [1_791_220_000n, 1_791_220_300n, 1_791_220_600n, 1_800_000_000n]) {
      expect(bytesToHex(questionKey({ ...pool, deadlineAt }, 300))).toBe(pinned);
      expect(bytesToHex(questionKeyOf({ ...pool, metric: metricAccount, deadlineAt }, 300))).toBe(pinned);
    }
    // The 59 bytes: kind, direction, metric, target, epoch, currency; node's SHA-256 of them is the pin.
    const target = new Uint8Array(16);
    new DataView(target.buffer).setBigUint64(0, 25_000_000_000n, true);
    const epoch = new Uint8Array(8);
    new DataView(epoch.buffer).setBigUint64(0, 900n, true);
    const bytes = Uint8Array.of(3, 0, ...new Uint8Array(32).fill(3), ...target, ...epoch, 0);
    expect([bytes.length, bytesToHex(node(bytes))]).toEqual([59, pinned]);
    // StakeAtLeast too; another epoch or target is another question.
    const stake = { ...pool, kind: 4, deadlineAt: 1n };
    expect(bytesToHex(questionKey(stake, 300))).toBe(bytesToHex(questionKey({ ...stake, deadlineAt: 601n }, 300)));
    expect(bytesToHex(questionKey({ ...pool, epoch: 901n, deadlineAt: 1n }, 300))).not.toBe(pinned);
    expect(bytesToHex(questionKey({ ...pool, target: 25_000_000_001n, deadlineAt: 1n }, 300))).not.toBe(pinned);
    // Sprint 46: kind 10 (`StakeShareAtLeast`) is read in its epoch too (QUESTION-FORMATS-SPEC section 5.3): 59 bytes.
    const share = { ...pool, kind: 10, target: 300n };
    const shareKey = bytesToHex(questionKey({ ...share, deadlineAt: 1n }, 300));
    expect(bytesToHex(questionKey({ ...share, deadlineAt: 1_800_000_000n }, 300))).toBe(shareKey);
    const shareTarget = new Uint8Array(16);
    new DataView(shareTarget.buffer).setBigUint64(0, 300n, true);
    const shareBytes = Uint8Array.of(10, 0, ...new Uint8Array(32).fill(3), ...shareTarget, ...epoch, 0);
    expect(bytesToHex(node(shareBytes))).toBe(shareKey);
    // Kind 9 keeps the deadline on the grid, as every kind not read by epoch.
    const clock = { ...pool, kind: 9, epoch: 0n };
    expect(bytesToHex(questionKey({ ...clock, deadlineAt: 1n }, 300))).not.toBe(
      bytesToHex(questionKey({ ...clock, deadlineAt: 601n }, 300)),
    );
  });

  test("the SDK's key is the kit's on 2,000 random questions and grids", () => {
    const next = lcg(5n);
    const signed = (bits: bigint) => next(2n ** bits) - 2n ** (bits - 1n);
    for (let i = 0; i < 2_000; i++) {
      const question = {
        // Every kind of the devnet build's enum (Sprint 46: kind 10 is read by epoch there).
        kind: Number(next(20n)),
        direction: Number(next(2n)),
        metricAccount: getAddressDecoder().decode(Uint8Array.from({ length: 32 }, () => Number(next(256n)))),
        target: signed(127n),
        deadlineAt: signed(40n),
        epoch: next(2n ** 64n),
        currency: Number(next(2n)),
      };
      const grid = [1, 60, 300, 86_400, Number(next(86_400n)) + 1][i % 5];
      // Sprint 47: kind 19 is keyed by its Cake's content (./cake-key.test.ts), never by these fields.
      if (question.kind === 19) {
        expect(() => questionKey(question, grid)).toThrow("content hash");
        continue;
      }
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

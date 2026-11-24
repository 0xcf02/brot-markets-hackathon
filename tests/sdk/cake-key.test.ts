/**
 * Purpose: kind 19's question key in the SDK (packages/sdk/src/read/cake-key.ts) against the program's vectors
 *          (tests/vectors/cake-question-keys.json, which programs/brot-markets/tests/cake_question_key.rs replays
 *          through `content.rs`): the same five questions built from the compact content an opening signs, the same
 *          content hash and the same key, byte for byte; a Cake on stake pools keyed by its pools, epochs, line and
 *          order whatever its opening and deadline; and `questionKey`'s kind 19 arm. Needs no binary.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { address, type Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import { cakeKeyVectors } from "./cake-vectors";

const VECTORS = cakeKeyVectors();
const NOW = 1_800_000_123n;
/** A week after `NOW`, on the question grid (300 s), as the Rust test names it. */
const DEADLINE = 1_800_604_800n;
const POOL_A = address("TT3BWSFsMqkbJQ3YTCmmJjCysv2sqStxRgs3wKcuT4P");
const POOL_B = address("azFVdHtAJN8BX3sbGAYkXvtdjdrT5U6rj9rovvUFos9");
const S = R.SubjectSource;
const price = (group: number, feedIndex: number) => ({ source: S.PythPrice, group, feedIndex });
const pool = (group: number, at: Address) => ({ source: S.StakePoolYield, group, pool: at });

/** The five vectors' questions, as cake_question_key.rs builds them. */
const ASKS: Record<string, R.CakeQuestion> = {
  "53 SOL against ETH, SOL": { format: R.Format.Duel, subjects: [price(0, 3), price(1, 1)], deadlineAt: DEADLINE },
  "53 SOL against ETH, USDC": {
    format: R.Format.Duel,
    subjects: [price(0, 3), price(1, 1)],
    deadlineAt: DEADLINE,
    currency: 1,
  },
  "54 BONK against WIF": {
    format: R.Format.Duel,
    subjects: [price(0, 7), price(1, 6)],
    deadlineAt: DEADLINE,
    orderDesc: true,
  },
  "55 two pools' yield": {
    format: R.Format.Duel,
    subjects: [pool(0, POOL_A), pool(1, POOL_B)],
    deadlineAt: DEADLINE,
    epochStart: 1_217n,
    epochEnd: 1_219n,
  },
  "F2 on a yield, 15 bps": {
    format: R.Format.OverUnder,
    subjects: [pool(0, POOL_B)],
    deadlineAt: DEADLINE,
    epochStart: 1_217n,
    epochEnd: 1_219n,
    line: 15n,
  },
};
const hex = (b: Uint8Array) => R.bytesToHex(b);

describe("kind 19's question key in the SDK", () => {
  test("every vector: the program's content hash and key, byte for byte", () => {
    expect(VECTORS.map((v) => v.name).sort()).toEqual(Object.keys(ASKS).sort());
    for (const v of VECTORS) {
      const q = ASKS[v.name]!;
      expect(v.now).toBe(NOW);
      const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: 2 };
      const hash = R.cakeContentHash(counts, R.expandedContent(q, NOW), R.storedSubjects(q, "devnet"));
      expect([v.name, hex(hash)]).toEqual([v.name, v.contentHash]);
      expect([v.name, hex(R.cakeKeyOf(q, NOW, "devnet"))]).toEqual([v.name, v.key]);
      expect(
        hex(
          R.questionKey(
            {
              ...q,
              kind: 19,
              direction: 0,
              metricAccount: POOL_A,
              target: 0n,
              epoch: 0n,
              currency: q.currency ?? 0,
              contentHash: hash,
            },
            300,
          ),
        ),
      ).toBe(v.key);
    }
  });

  test("a pool Cake's key ignores its opening and deadline; a price Cake's opening counts on the 300 s grid", () => {
    const q = ASKS["55 two pools' yield"]!;
    const at = (now: bigint, deadlineAt = DEADLINE) => hex(R.cakeKeyOf({ ...q, deadlineAt }, now, "devnet"));
    expect(at(NOW + 9_000n, DEADLINE + 3_600n)).toBe(at(NOW));
    const p = ASKS["53 SOL against ETH, SOL"]!;
    const key = (now: bigint) => hex(R.cakeKeyOf(p, now, "devnet"));
    expect(key(NOW + 60n)).toBe(key(NOW));
    expect(key(NOW + 300n)).not.toBe(key(NOW));
    expect(() =>
      R.questionKey(
        { kind: 19, direction: 0, metricAccount: POOL_A, target: 0n, deadlineAt: 0n, epoch: 0n, currency: 0 },
        300,
      ),
    ).toThrow("content hash");
    expect(() => R.storedSubjects({ ...p, subjects: [price(0, 250)] }, "devnet")).toThrow("FeedNotOnList");
  });
});

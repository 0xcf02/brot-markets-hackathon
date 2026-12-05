/**
 * Purpose: the pot's question key in the SDK (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1 and 4.2; read/pot-key.ts) against
 *          the test kit's own oracle of the program's `pots/content.rs` (tests/brot/questions-pot-kit.ts: node's SHA-256,
 *          independent of both): the same bytes for the same question at any chain time, the opening on the 300 s grid for
 *          F4 and none for a level format, the currency and every content field in the key, and the compact content's
 *          values placed as `expand_into` places them. Needs no binary.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import { potKeyOf as kitKey, type PotAsk as KitAsk } from "../brot/questions-pot-kit";

const INDEX = { BTC: 0, ETH: 1, SOL: 3 } as const;
/** Ascending feed id: BTC, SOL, ETH (the canonical order). */
const FEEDS = ["BTC", "SOL", "ETH"] as const;
const T0 = 1_800_000_000n - (1_800_000_000n % 300n);

const askOf = (over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  format: Format.MultipleChoice,
  answerCount: 3,
  subjects: FEEDS.map((f) => ({ source: SubjectSource.PythPrice, feedIndex: INDEX[f] })),
  deadlineAt: T0 + 7n * 86_400n,
  ...over,
});
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const sdk = (a: R.PotAsk, currency: number, at: bigint) => hex(R.potKeyOf(a, currency, at, "devnet"));
const kit = (a: R.PotAsk, currency: number, at: bigint) => {
  const k: KitAsk = { deadlineAt: a.deadlineAt, usdc: currency === 1, orderDesc: a.orderDesc ? 1 : 0, feeds: FEEDS };
  return hex(kitKey(k, at));
};

const E8 = 100_000_000n;
const DEADLINE = 1_800_604_800n;
const at = (index: number): R.PotSubjectAsk => ({ source: SubjectSource.PythPrice, feedIndex: index });
/** The six questions of tests/vectors/pot-question-keys.json (lane qp), as the SDK names them: BTC 0, SOL 3, ETH 1, BONK 6, WIF 7. */
const VECTORS: { ask: R.PotAsk; currency: number }[] = [
  { ask: askOf({ deadlineAt: DEADLINE }), currency: 0 },
  { ask: askOf({ deadlineAt: DEADLINE }), currency: 1 },
  { ask: askOf({ deadlineAt: DEADLINE, subjects: [at(7), at(6), at(3)], orderDesc: true }), currency: 0 },
  {
    ask: askOf({ format: Format.Ranges, subjects: [at(3)], deadlineAt: DEADLINE, values: [100n * E8, 200n * E8] }),
    currency: 0,
  },
  {
    ask: askOf({ format: Format.Race, subjects: [at(3)], deadlineAt: DEADLINE, values: [150n * E8, 90n * E8] }),
    currency: 0,
  },
  {
    ask: askOf({
      format: Format.Guess,
      subjects: [at(3)],
      answerCount: 0,
      deadlineAt: DEADLINE,
      values: [E8, 1_000n * E8, E8 / 100n],
    }),
    currency: 1,
  },
];

describe("the pot's question key", () => {
  test("lane qp's six vectors (F4 in SOL and USDC and least, F5, a race, a guess): content hash and key to the byte", () => {
    const file = JSON.parse(readFileSync("tests/vectors/pot-question-keys.json", "utf8")) as {
      now: string;
      content_hash: string;
      key: string;
    }[];
    expect(file).toHaveLength(VECTORS.length);
    for (const [i, row] of file.entries()) {
      const { ask, currency } = VECTORS[i]!;
      const now = BigInt(row.now);
      const content = R.potExpandedContent(ask, currency, now);
      const hash = R.potContentHash(ask, content, R.potStoredSubjects(ask, "devnet"));
      expect([hex(hash), sdk(ask, currency, now)]).toEqual([row.content_hash, row.key]);
    }
  });

  test("the SDK's key is the kit oracle's, for each currency, order and deadline, at any chain time", () => {
    for (const at of [T0 + 1n, T0 + 59n, T0 + 61n, T0 + 299n, T0 + 300n, T0 + 12_345n])
      for (const currency of [0, 1])
        for (const orderDesc of [false, true])
          for (const days of [7n, 8n]) {
            const a = askOf({ orderDesc, deadlineAt: T0 + days * 86_400n });
            expect(sdk(a, currency, at)).toBe(kit(a, currency, at));
          }
  });

  test("F4 hashes its opening on the 300 s grid: five minutes apart, two questions; inside one, a single one", () => {
    const a = askOf();
    expect(sdk(a, 0, T0 + 10n)).toBe(sdk(a, 0, T0 + 299n));
    expect(sdk(a, 0, T0 + 299n)).not.toBe(sdk(a, 0, T0 + 300n));
  });

  test("a level format hashes no opening; the currency, the deadline, the order and the feeds are in the key", () => {
    const level = askOf({ format: Format.Ranges });
    expect(sdk(level, 0, T0 + 10n)).toBe(sdk(level, 0, T0 + 3_000n));
    const a = askOf();
    const keys = [
      sdk(a, 0, T0),
      sdk(a, 1, T0),
      sdk(askOf({ orderDesc: true }), 0, T0),
      sdk(askOf({ deadlineAt: a.deadlineAt + 300n }), 0, T0),
      sdk(askOf({ subjects: a.subjects.slice(0, 2), answerCount: 2 }), 0, T0),
    ];
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((k) => k.length === 64)).toBe(true);
  });

  test("the compact content's values land where expand_into puts them, and an unread value is refused", () => {
    const v = [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n];
    const at = (format: Format, values: bigint[]) => R.potExpandedContent(askOf({ format, values }), 0, T0 + 61n);
    const mc = at(Format.MultipleChoice, v);
    expect([mc.bounds, mc.threshold, mc.targets, mc.guessMin]).toEqual([
      [1n, 2n, 3n, 4n, 5n, 6n, 7n],
      8n,
      [0n, 0n, 0n, 0n],
      0n,
    ]);
    const race = at(Format.Race, v.slice(0, 4));
    expect([race.targets, race.bounds[0], race.threshold]).toEqual([[1n, 2n, 3n, 4n], 0n, 0n]);
    const guess = at(Format.Guess, v.slice(0, 3));
    expect([guess.guessMin, guess.guessMax, guess.guessStep, guess.targets[0]]).toEqual([1n, 2n, 3n, 0n]);
    expect(R.onGrid(BigInt(mc.opensAt), 60n)).toBe(BigInt(mc.opensAt));
    expect(mc.opensAt).toBe(T0 + 60n);
    for (const [format, values] of [
      [Format.Race, v.slice(0, 5)],
      [Format.Guess, v.slice(0, 4)],
    ] as const) {
      let refused: unknown;
      try {
        at(format, [...values]);
      } catch (error) {
        refused = (error as { errorName?: string }).errorName;
      }
      expect(refused).toBe("CakeContentInvalid");
    }
  });
});

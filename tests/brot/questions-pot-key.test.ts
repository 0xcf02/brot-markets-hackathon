/**
 * Purpose: the pot's question key as vectors (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 4.2 and 8.2): six questions
 *          (F4 in SOL and USDC and "least", a level format F5, a race and a guess), each with the content hash and the
 *          key the kit's own oracle computes (./questions-pot-kit.ts, node's SHA-256), held in
 *          tests/vectors/pot-question-keys.json, which programs/brot-markets/tests/pot_question_key.rs replays against
 *          `pots/content.rs`. The SDK's `questionKey` has no pot arm yet (lane qw's pass): its test replays this file
 *          when it has. Needs no binary. `BROT_WRITE_VECTORS=1` rewrites the file. Filter:
 *          `bun test tests/ -t "pot question key"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";

import { onGrid } from "./questions-cake-kit";
import { E8, PotFormat, potHashOf, potKeyOf, type PotAsk } from "./questions-pot-kit";

const FILE = "tests/vectors/pot-question-keys.json";
const NOW = 1_800_000_123n;
/** A week after `NOW`, on the question grid (300 s). */
const DEADLINE = 1_800_604_800n;

const VECTORS: { name: string; ask: PotAsk }[] = [
  { name: "F4 BTC, SOL, ETH, SOL", ask: { deadlineAt: DEADLINE } },
  { name: "F4 BTC, SOL, ETH, USDC", ask: { deadlineAt: DEADLINE, usdc: true } },
  { name: "F4 least, WIF, BONK, SOL", ask: { deadlineAt: DEADLINE, feeds: ["WIF", "BONK", "SOL"], orderDesc: 1 } },
  {
    name: "F5 ranges on SOL, two bounds",
    ask: {
      format: PotFormat.Ranges,
      feeds: ["SOL"],
      answerCount: 3,
      deadlineAt: DEADLINE,
      values: [100n * E8, 200n * E8],
    },
  },
  {
    name: "F8 race to two targets on SOL",
    ask: {
      format: PotFormat.Race,
      feeds: ["SOL"],
      answerCount: 3,
      deadlineAt: DEADLINE,
      values: [150n * E8, 90n * E8],
    },
  },
  {
    name: "F7 guess on SOL, USDC",
    ask: {
      format: PotFormat.Guess,
      feeds: ["SOL"],
      answerCount: 0,
      deadlineAt: DEADLINE,
      usdc: true,
      values: [1n * E8, 1_000n * E8, E8 / 100n],
    },
  },
];

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const computed = VECTORS.map((v) => ({
  name: v.name,
  now: NOW.toString(),
  content_hash: hex(potHashOf(v.ask, NOW)),
  key: hex(potKeyOf(v.ask, NOW)),
}));

describe("pot question key", () => {
  test("the kit's oracle gives the committed vectors, which the program's content.rs replays", () => {
    if (process.env.BROT_WRITE_VECTORS === "1") writeFileSync(FILE, `${JSON.stringify(computed, null, 2)}\n`);
    expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(computed);
  });

  test("a format measured from a baseline: the same content 299 s later is the same key, 300 s later another", () => {
    const ask = VECTORS[0]!.ask;
    const grid = NOW - (NOW % 300n);
    expect(hex(potKeyOf(ask, grid + 299n))).toBe(hex(potKeyOf(ask, grid)));
    expect(hex(potKeyOf(ask, grid + 300n))).not.toBe(hex(potKeyOf(ask, grid)));
    expect(onGrid(NOW) % 300n).toBe(0n);
  });

  test("a level format hashes no opening: one pot per question while its marker exists", () => {
    const ask = VECTORS[3]!.ask;
    expect(hex(potKeyOf(ask, NOW))).toBe(hex(potKeyOf(ask, NOW + 86_400n)));
  });

  test("the currency, the answers' order and the deadline each make another question", () => {
    const [sol, usdc, least] = VECTORS.map((v) => hex(potKeyOf(v.ask, NOW)));
    expect(new Set([sol, usdc, least]).size).toBe(3);
    expect(hex(potKeyOf({ ...VECTORS[0]!.ask, deadlineAt: DEADLINE + 300n }, NOW))).not.toBe(sol);
  });
});

/**
 * Purpose: kind 19's question key as vectors (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1 and 5.3): five two-answer
 *          questions (53 in SOL and USDC, 54, 55 and an F2 on a yield), each with the content hash and the key the
 *          kit's own oracle computes (./questions-cake-kit.ts, node's SHA-256), held in tests/vectors/cake-question-keys.json,
 *          which programs/brot-markets/tests/cake_question_key.rs replays against `content.rs`. The SDK's `questionKey`
 *          has no kind 19 arm yet (lane qw's pass): its test replays this file when it has. Needs no binary.
 *          `BROT_WRITE_VECTORS=1` rewrites the file. Filter: `bun test tests/ -t "kind 19 question key"`.
 * Version: 0.2.0 (Sprint 47's fix round: the deadline on the question grid; a pool Cake's key ignores its opening and
 *          its deadline, amended PROP 2, ORCH 2026-11-24; the vectors rewritten)
 * Sprint:  47 (the Cake and kind 19)
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";

import { address } from "@solana/kit";

import { cakeKeyOf, contentHashOf, Format, Source, type CakeAsk } from "./questions-cake-kit";

const FILE = "tests/vectors/cake-question-keys.json";
const NOW = 1_800_000_123n;
/** A week after `NOW`, on the question grid (300 s). */
const DEADLINE = 1_800_604_800n;
const POOL_A = address("TT3BWSFsMqkbJQ3YTCmmJjCysv2sqStxRgs3wKcuT4P");
const POOL_B = address("azFVdHtAJN8BX3sbGAYkXvtdjdrT5U6rj9rovvUFos9");

const VECTORS: { name: string; ask: CakeAsk }[] = [
  {
    name: "53 SOL against ETH, SOL",
    ask: {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" },
        { source: Source.PythPrice, group: 1, feed: "ETH" },
      ],
      deadlineAt: DEADLINE,
    },
  },
  {
    name: "53 SOL against ETH, USDC",
    ask: {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "SOL" },
        { source: Source.PythPrice, group: 1, feed: "ETH" },
      ],
      deadlineAt: DEADLINE,
      usdc: true,
    },
  },
  {
    name: "54 BONK against WIF",
    ask: {
      format: Format.Duel,
      subjects: [
        { source: Source.PythPrice, group: 0, feed: "WIF" },
        { source: Source.PythPrice, group: 1, feed: "BONK" },
      ],
      deadlineAt: DEADLINE,
      orderDesc: 1,
    },
  },
  {
    name: "55 two pools' yield",
    ask: {
      format: Format.Duel,
      subjects: [
        { source: Source.StakePoolYield, group: 0, pool: POOL_A },
        { source: Source.StakePoolYield, group: 1, pool: POOL_B },
      ],
      deadlineAt: DEADLINE,
      epochStart: 1_217n,
      epochEnd: 1_219n,
    },
  },
  {
    name: "F2 on a yield, 15 bps",
    ask: {
      format: Format.OverUnder,
      subjects: [{ source: Source.StakePoolYield, group: 0, pool: POOL_B }],
      deadlineAt: DEADLINE,
      epochStart: 1_217n,
      epochEnd: 1_219n,
      line: 15n,
    },
  },
];

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const computed = VECTORS.map((v) => ({
  name: v.name,
  now: NOW.toString(),
  content_hash: hex(contentHashOf(v.ask, NOW)),
  key: hex(cakeKeyOf(v.ask, NOW)),
}));

describe("kind 19 question key", () => {
  test("the kit's oracle gives the committed vectors, which the program's content.rs replays", () => {
    if (process.env.BROT_WRITE_VECTORS === "1") writeFileSync(FILE, `${JSON.stringify(computed, null, 2)}\n`);
    expect(JSON.parse(readFileSync(FILE, "utf8"))).toEqual(computed);
  });

  test("the opening's five-minute grid: the same content 299 s later is the same key, 300 s later another", () => {
    const ask = VECTORS[0]!.ask;
    const grid = NOW - (NOW % 300n);
    expect(hex(cakeKeyOf(ask, grid + 299n))).toBe(hex(cakeKeyOf(ask, grid)));
    expect(hex(cakeKeyOf(ask, grid + 300n))).not.toBe(hex(cakeKeyOf(ask, grid)));
  });

  test("a pool Cake is one question whatever its opening and its deadline inside E1", () => {
    const pools = VECTORS[3]!.ask;
    const key = hex(cakeKeyOf(pools, NOW));
    expect(hex(cakeKeyOf({ ...pools, deadlineAt: DEADLINE + 3_600n }, NOW + 86_400n))).toBe(key);
    expect(hex(cakeKeyOf({ ...pools, epochEnd: 1_220n }, NOW))).not.toBe(key);
  });
});

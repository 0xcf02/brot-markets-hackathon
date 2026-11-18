/**
 * Purpose: the question expansion's account decoders (`decodeCake`, `decodePot`, `decodePotEntry`, `decodePotJoin`,
 *          `decodeLedgerRules`; QUESTION-FORMATS-SPEC 1.0.2 section 4): each reads what the test kit's hand-written
 *          layout reads (tests/brot/structs-questions.ts, the independent oracle tests/brot/idl.test.ts holds to the
 *          IDL), refuses what the program's loader refuses in its order, and is listed by its size and tag. Needs no
 *          binary.
 * Version: 0.2.0 (the fix round: bools read strictly, the pot's key length)
 * Sprint:  44 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { decode, offsetOf, type Layout } from "../brot/layouts";
import { normalized, sampleBytes } from "../brot/idl";
import * as SQ from "../brot/structs-questions";

type Decode = (account: R.RawAccount) => unknown;
const FIVE: readonly [string, keyof typeof R.ACCOUNT_TAG, Decode, Layout][] = [
  ["Cake", "cake", R.decodeCake, SQ.CAKE],
  ["Pot", "pot", R.decodePot, SQ.POT],
  ["PotEntry", "potEntry", R.decodePotEntry, SQ.POT_ENTRY],
  ["PotJoin", "potJoin", R.decodePotJoin, SQ.POT_JOIN],
  ["LedgerRules", "ledgerRules", R.decodeLedgerRules, SQ.LEDGER_RULES],
];

/** The type's sample bytes (tests/brot/idl.ts) with its own tag and layout version. */
function sample(name: string, kind: keyof typeof R.ACCOUNT_TAG): Uint8Array {
  const bytes = sampleBytes(name);
  bytes.set([R.ACCOUNT_TAG[kind], R.LAYOUT_VERSION[kind]], 0);
  return bytes;
}

const problem = (decodeIt: Decode, account: R.RawAccount) => {
  try {
    decodeIt(account);
    return "decoded";
  } catch (error) {
    return (error as R.AccountRefused).problem;
  }
};

describe("the question expansion's account decoders", () => {
  test("each reads every field as the hand-written layout does", () => {
    for (const [name, kind, decodeIt, layout] of FIVE) {
      const bytes = sample(name, kind);
      expect([name, bytes.length]).toEqual([name, R.ACCOUNT_LEN[kind]]);
      const read = decodeIt({ owner: R.PROGRAM_ID, data: bytes });
      expect([name, normalized(read)]).toEqual([name, normalized(decode(layout, bytes))]);
    }
  });

  test("each refuses what the loader refuses, in its order: owner, size, tag, layout version", () => {
    for (const [name, kind, decodeIt] of FIVE) {
      const bytes = sample(name, kind);
      const ok = { owner: R.PROGRAM_ID, data: bytes };
      expect([name, problem(decodeIt, ok)]).toEqual([name, "decoded"]);
      expect([name, problem(decodeIt, { ...ok, owner: R.SYSTEM_PROGRAM_ID })]).toEqual([name, "WrongOwner"]);
      expect([name, problem(decodeIt, { ...ok, data: bytes.slice(0, -1) })]).toEqual([name, "WrongLength"]);
      const campaign = Uint8Array.of(R.ACCOUNT_TAG.campaign, ...bytes.slice(1));
      expect([name, problem(decodeIt, { ...ok, data: campaign })]).toEqual([name, "WrongTag"]);
      const version = Uint8Array.of(bytes[0], 2, ...bytes.slice(2));
      expect([name, problem(decodeIt, { ...ok, data: version })]).toEqual([name, "WrongLayoutVersion"]);
    }
  });

  test("a Campaign never decodes as a Cake, nor a Cake as a Campaign: the tag decides, the sizes differ", () => {
    const cake = sample("Cake", "cake");
    expect(() => R.decodeCampaign({ owner: R.PROGRAM_ID, data: cake })).toThrow(R.AccountRefused);
    const entry = sample("PotEntry", "potEntry");
    // A PotEntry is an Entry's size (192 bytes): only the tag tells them apart.
    expect(entry.length).toBe(R.ACCOUNT_LEN.entry);
    expect(problem(R.decodeEntry, { owner: R.PROGRAM_ID, data: entry })).toBe("WrongTag");
  });

  test("the listing filters name each by its size and its tag byte", () => {
    for (const [, kind] of FIVE) {
      const [size, tag] = R.accountFilters(kind);
      expect(size.dataSize).toBe(BigInt(R.ACCOUNT_LEN[kind]));
      expect(tag.memcmp.offset).toBe(0n);
    }
  });

  test("a bool byte reads 0 or 1, as the program's `bool` does; any other byte is refused (the diff audit's L-4)", () => {
    // The two bools of the new accounts: `LedgerRules.set` (byte 3) and a Cake's `content.order_desc` (byte 75).
    for (const [name, kind, decodeIt, layout, field] of [
      ["Cake", "cake", R.decodeCake, SQ.CAKE, "content"],
      ["LedgerRules", "ledgerRules", R.decodeLedgerRules, SQ.LEDGER_RULES, "set"],
    ] as const) {
      const at = offsetOf(layout, field) + (name === "Cake" ? offsetOf(SQ.CAKE_CONTENT, "order_desc") : 0);
      const ok = sample(name, kind);
      for (const byte of [0, 1]) {
        ok[at] = byte;
        expect([name, byte, problem(decodeIt, { owner: R.PROGRAM_ID, data: ok })]).toEqual([name, byte, "decoded"]);
      }
      ok[at] = 2;
      expect([name, problem(decodeIt, { owner: R.PROGRAM_ID, data: ok })]).toEqual([name, "BadBool"]);
    }
  });

  test("a pot's address takes a 32-byte question key, nothing shorter or longer", async () => {
    for (const length of [0, 31, 33]) expect(() => R.findPotPda(new Uint8Array(length))).toThrow("32 bytes");
    expect((await R.findPotPda(new Uint8Array(32)))[0]).toBeTypeOf("string");
  });

  test("the flags and the winners' bitmask", () => {
    expect(R.CAKE_FLAGS).toEqual({ houseDemo: 1, ledger: 2, manipulable: 4 });
    expect(R.POT_FLAGS).toEqual({ house: 1, credit: 2, usdc: 4 });
    expect(R.cakeWinners({ winners: 0b1010_0101, answerCount: 8 })).toEqual([0, 2, 5, 7]);
    expect(R.cakeWinners({ winners: 0b100, answerCount: 2 })).toEqual([]);
  });
});

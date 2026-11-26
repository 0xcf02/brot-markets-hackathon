/**
 * Purpose: the race's touch and the Clock's crossing in `cake_record` (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4, 5.1, 6.8
 *          and 6.9; Sprint 51): `what` 3 (one subject, its minute `at`, one price account after the listed slots) and `what` 4
 *          (one subject, `at` zero, no account), built by `buildCakeRecord` and `buildPotRecord`, byte for byte the Codama
 *          client's and the kit's own raw builder (tests/brot/questions-cake-flow.ts); what each refuses in shape (a touch of two
 *          subjects, off the minute, with no proof; a crossing with an account or a minute); the signed-bytes summary of all
 *          five `what` bytes (a pot's Cake only for 2 to 4, exactly the accounts each takes, a writable or extra account
 *          refused, a kind 19 Cake refused as the program does). Needs no binary.
 *          Filter: `bun test tests/ -t "a race's touch"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole, generateKeyPairSigner, type Address, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as C from "../../packages/sdk/src/idl/generated";
import * as P from "../brot/program";
import { cakeRecordIx } from "../brot/questions-cake-flow";
import { cakeOf } from "../site/pot-fixtures";
import { shape } from "./cake-pairs";

const MINUTE = 1_800_000_060n;
const devnet = { cluster: "devnet" as const };
const say = (ix: Instruction, context: object = devnet) => T.summarizeInstructions([ix], { context }).items[0]!;

async function setUp() {
  const pot = await P.potPda(Uint8Array.from({ length: 32 }, (_, i) => i + 51));
  const [a, b] = [(await generateKeyPairSigner()).address, (await generateKeyPairSigner()).address];
  return { pot, cake: await P.potCakePda(pot), a, b };
}
const ro = (address: Address) => ({ address, role: AccountRole.READONLY });

describe("a race's touch and the Clock's crossing in cake_record", () => {
  test("a touch is one subject at a whole minute with one price account: the client's, the kit's and the SDK's bytes agree", async () => {
    const s = await setUp();
    const sdk = await T.buildCakeRecord({
      owner: s.pot,
      pot: true,
      what: "touch",
      subjects: [2],
      accounts: [s.a],
      at: MINUTE,
    });
    const codama = C.getCakeRecordInstruction({ cake: s.cake, owner: s.pot, what: 3, subjects: 0b100, at: MINUTE });
    expect(shape(sdk)).toEqual(shape({ ...codama, accounts: [...codama.accounts, ro(s.a)] }));
    expect(shape(sdk)).toEqual(shape(cakeRecordIx(s.cake, s.pot, 3, 0b100, [s.a], MINUTE)));
    expect([sdk.data?.[1], T.CAKE_RECORD_WHAT.touch, T.CAKE_RECORD_WHAT.crossing]).toEqual([3, 3, 4]);
  });

  test("a crossing is the Clock subject and no account, with a minute of zero", async () => {
    const s = await setUp();
    const sdk = await T.buildCakeRecord({ owner: s.pot, pot: true, what: "crossing", subjects: [0], accounts: [] });
    const codama = C.getCakeRecordInstruction({ cake: s.cake, owner: s.pot, what: 4, subjects: 0b1, at: 0n });
    expect(shape(sdk)).toEqual(shape(codama));
    expect(shape(sdk)).toEqual(shape(cakeRecordIx(s.cake, s.pot, 4, 0b1, [], 0n)));
    expect(sdk.accounts).toHaveLength(4);
  });

  test("the builders refuse a shape the program would: two subjects, off the minute, a stray account or minute", async () => {
    const s = await setUp();
    const rec = (o: Partial<Parameters<typeof T.buildCakeRecord>[0]>) =>
      T.buildCakeRecord({ owner: s.pot, pot: true, what: "touch", subjects: [0], accounts: [s.a], at: MINUTE, ...o });
    await expect(rec({ subjects: [0, 1], accounts: [s.a, s.b] })).rejects.toThrow("exactly one subject");
    await expect(rec({ at: MINUTE + 1n })).rejects.toThrow("whole minute");
    await expect(rec({ at: 0n })).rejects.toThrow("whole minute");
    await expect(rec({ accounts: [] })).rejects.toThrow("one proof or pool");
    await expect(rec({ what: "measure" })).rejects.toThrow("only a touch names a minute");
    await expect(rec({ what: "crossing", at: 0n })).rejects.toThrow("takes no account");
    await expect(rec({ what: "crossing", accounts: [], at: MINUTE })).rejects.toThrow("only a touch names a minute");
    await expect(rec({ what: "crossing", subjects: [0, 1], accounts: [], at: 0n })).rejects.toThrow("exactly one");
  });

  test("a pot's record: a touch takes one price proof, a crossing the Clock subject and nothing after it", async () => {
    const s = await setUp();
    const prices = cakeOf({ format: R.Format.Race, symbols: ["Crypto.SOL/USD", "Crypto.BTC/USD"], answers: 3 });
    const clock = {
      ...cakeOf({ format: R.Format.When, symbols: ["Crypto.SOL/USD"], answers: 3 }),
      subjects: cakeOf({ symbols: ["Crypto.SOL/USD"] }).subjects.map((x) => ({ ...x, source: R.SubjectSource.Clock })),
    };
    const touch = await T.buildPotRecord({
      pot: s.pot,
      cake: prices,
      what: "touch",
      subjects: [1],
      proofs: [s.a],
      at: MINUTE,
    });
    expect(shape(touch)).toEqual(shape(cakeRecordIx(s.cake, s.pot, 3, 0b10, [s.a], MINUTE)));
    await expect(T.buildPotRecord({ pot: s.pot, cake: prices, what: "touch", at: MINUTE })).rejects.toThrow(
      "exactly one",
    );
    await expect(
      T.buildPotRecord({ pot: s.pot, cake: prices, what: "touch", subjects: [0], proofs: [], at: MINUTE }),
    ).rejects.toThrow("one proof");
    await expect(
      T.buildPotRecord({ pot: s.pot, cake: clock, what: "touch", subjects: [0], proofs: [s.a], at: MINUTE }),
    ).rejects.toThrow("price subject");
    const crossing = await T.buildPotRecord({ pot: s.pot, cake: clock, what: "crossing", subjects: [0] });
    expect(shape(crossing)).toEqual(shape(cakeRecordIx(s.cake, s.pot, 4, 0b1, [], 0n)));
    await expect(
      T.buildPotRecord({ pot: s.pot, cake: clock, what: "crossing", subjects: [0], proofs: [s.a] }),
    ).rejects.toThrow("no account");
    await expect(T.buildPotRecord({ pot: s.pot, cake: prices, what: "crossing", subjects: [0] })).rejects.toThrow(
      "Clock subject",
    );
  });

  test("the summary says what each record proves from its bytes, and trusts exactly the accounts each takes", async () => {
    const s = await setUp();
    const touch = await T.buildCakeRecord({
      owner: s.pot,
      pot: true,
      what: "touch",
      subjects: [1],
      accounts: [s.a],
      at: MINUTE,
    });
    const item = say(touch);
    expect(item.trusted).toBe(true);
    expect(item.text).toContain(`reached its target at ${R.formatUtc(MINUTE)}`);
    expect(item.text).toContain(`proved by the price account ${s.a}`);
    expect(item.text).toContain("first price update at or after that minute");
    const crossing = await T.buildCakeRecord({
      owner: s.pot,
      pot: true,
      what: "crossing",
      subjects: [0],
      accounts: [],
    });
    expect(say(crossing)).toMatchObject({
      trusted: true,
      text: expect.stringContaining("cluster's own clock (no account is passed)"),
    });
    const stamp = await T.buildCakeRecord({
      owner: s.pot,
      pot: true,
      what: "stamp",
      subjects: [0, 1],
      accounts: [s.a, s.b],
    });
    expect(say(stamp)).toMatchObject({
      trusted: true,
      text: expect.stringContaining(`from the Meteora DBC curve ${s.a}, ${s.b}`),
    });
    // Exactly the accounts each takes: an extra, a missing or a writable one is refused.
    const extra = (ix: Instruction, ...m: { address: Address; role: AccountRole }[]): Instruction => ({
      ...ix,
      accounts: [...(ix.accounts ?? []), ...m],
    });
    const refused = [
      extra(touch, ro(s.b)),
      extra({ ...touch, accounts: touch.accounts?.slice(0, -1) }),
      extra({ ...touch, accounts: touch.accounts?.slice(0, -1) }, { address: s.a, role: AccountRole.WRITABLE }),
      extra(crossing, ro(s.a)),
      extra({ ...stamp, accounts: stamp.accounts?.slice(0, -1) }),
    ];
    for (const ix of refused) expect(say(ix).trusted).toBe(false);
    const withData = (ix: Instruction, at: number, byte: number): Instruction => {
      const data = Uint8Array.from(ix.data ?? []);
      data[at] = byte;
      return { ...ix, data };
    };
    // A touch off the minute, of two subjects, or a crossing with a minute; a `what` past 4; the program refuses each.
    expect(say(withData(touch, 4, 1)).trusted).toBe(false);
    expect(say(withData(touch, 2, 0b11)).trusted).toBe(false);
    expect(say(withData(crossing, 4, 60)).trusted).toBe(false);
    expect(say(withData(touch, 1, 5)).trusted).toBe(false);
    // Not on mainnet, and not with no cluster named.
    for (const ix of [touch, crossing, stamp]) {
      expect(say(ix, { cluster: "mainnet" }).trusted).toBe(false);
      expect(T.summarizeInstructions([ix]).trusted).toBe(false);
    }
  });

  test("a kind 19 campaign's Cake takes only a baseline and a measure: a stamp, a touch and a crossing are refused as the program does", async () => {
    const s = await setUp();
    const campaign = await P.campaignPda(51n);
    for (const [what, at, accounts] of [
      ["stamp", undefined, [s.a]],
      ["touch", MINUTE, [s.a]],
      ["crossing", undefined, []],
    ] as const) {
      const ix = await T.buildCakeRecord({
        owner: campaign,
        what,
        subjects: [0],
        accounts,
        ...(at === undefined ? {} : { at }),
      });
      const item = say(ix);
      expect([what, item.trusted, item.text]).toEqual([what, false, expect.stringContaining("InstructionNotBuilt")]);
    }
  });
});

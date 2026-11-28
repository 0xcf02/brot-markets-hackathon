/**
 * Purpose: what the signed-bytes summary trusts of a pot join's typed guess (split from ./pot-guess-trust.test.ts in Sprint 53, red team L5): a nonzero
 *          guess only on a pot the screen read as a guess's (no answers) and on answer 0, never negative, on the question's grid when
 *          the pot's Cake was read too, and none on a pot with answers. Needs no binary.
 *          Filter: `bun test tests/ -t "the typed guess's join trust"`.
 * Version: 0.1.0
 * Sprint:  53 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { potSlots } from "./pot-pairs";

type Ctx = NonNullable<T.SummaryOptions["context"]>;
const one = (ix: Instruction, ctx: Ctx = {}) =>
  T.summarizeInstructions([ix], { context: { cluster: "devnet", ...ctx } }).items[0]!;
const E8 = 100_000_000n;

describe("the typed guess's join trust", () => {
  test("a join's guess: only on a pot read as a guess's with answer 0, never negative; none on a pot with answers", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const join = (answer: number, guess: bigint) =>
      T.buildPotJoin({
        baker: who,
        pot: at.pot,
        answer,
        amount: 1_000_000n,
        minReturnBps: 9_000,
        expectedEntryTotal: 0n,
        joinIndex: 0,
        guess,
      });
    const read = (o: object) => ({ pots: new Map([[at.pot, { currency: 0, ...o } as never]]) }) as Ctx;
    expect(one(await join(0, 5n), read({ answerCount: 3 })).trusted).toBe(false);
    expect(one(await join(0, 0n), read({ answerCount: 3 })).trusted).toBe(true);
    expect(one(await join(0, 7n), read({ answerCount: 0 })).trusted).toBe(true);
    // Sprint 53 (red team L5): no pot read, a nonzero guess is not trusted; on any answer but 0 it is refused whatever the pot is.
    expect(one(await join(0, 5n)).trusted).toBe(false);
    expect(one(await join(0, 0n)).trusted).toBe(true);
    expect(one(await join(3, 5n)).trusted).toBe(false);
    expect(one(await join(3, 5n), read({ answerCount: 3 })).trusted).toBe(false);
    // With the pot's Cake read: a guess on its grid (10e8 to 410e8, step 1e8) is trusted, one off it or out of range is not, and
    // a Cake that is not a guess's takes none.
    const cakeRead = (format: R.Format) =>
      ({
        ...read({ answerCount: 0 }),
        cakes: new Map([
          [at.cake, { format, content: { guessMin: 10n * E8, guessMax: 410n * E8, guessStep: E8 } } as never],
        ]),
      }) as Ctx;
    expect(one(await join(0, 120n * E8), cakeRead(Format.Guess)).trusted).toBe(true);
    for (const off of [120n * E8 + 1n, 9n * E8, 411n * E8, 0n]) {
      const said = one(await join(0, off), cakeRead(Format.Guess));
      expect([off, said.trusted]).toEqual([off, false]);
      expect(said.text).toContain("GuessOffGrid");
    }
    expect(one(await join(0, 120n * E8), cakeRead(Format.Ranges)).trusted).toBe(false);
    expect(one(await join(0, 0n), read({ answerCount: 0 })).text).toContain("with the guess 0");
    expect(one(await join(3, 7n), read({ answerCount: 0 })).trusted).toBe(false);
    expect(one(await join(0, -7n), read({ answerCount: 0 })).trusted).toBe(false);
    expect(one(await join(0, -7n)).trusted).toBe(false);
  });
});

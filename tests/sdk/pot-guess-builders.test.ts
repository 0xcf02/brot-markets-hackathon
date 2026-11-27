/**
 * Purpose: the typed guess's builders and their signed-bytes summaries (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 52): `pot_guess_recount`
 *          (69) against the test kit's own encoder (accounts and data), `cake_resolve` carrying the claimed radius (the kit's
 *          `CAKE_RESOLVE_ARGS`; zero by default; a negative one refused), `pot_tally` for a recount pass with no join account (only with
 *          `recount: true`, and a plain tally still needs one), the join's guess in the bytes, and what the summary says and trusts: a recount
 *          is named, a tally with no join is trusted only on a pot the screen read as a typed guess's, a resolve says the radius it claims
 *          and is refused for a Cake read as another format's. Needs no binary. Filter: `bun test tests/ -t "the typed guess's builders"`.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { stub, stubIx } from "../brot/stubs-v5";
import { shape } from "./cake-pairs";
import { KEY, potSlots } from "./pot-pairs";

const one = (ix: Awaited<ReturnType<typeof T.buildPotFinalize>>, ctx: NonNullable<T.SummaryOptions["context"]> = {}) =>
  T.summarizeInstructions([ix], { context: { cluster: "devnet", ...ctx } }).items[0]!;

describe("the typed guess's builders", () => {
  test("pot_guess_recount: its accounts and data are the kit's; the builder takes the pot alone", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address);
    const sdk = await T.buildPotGuessRecount({ pot: at.pot });
    expect(shape(sdk)).toEqual(shape(await stubIx(stub("PotGuessRecount"), who, {}, at)));
    expect(R.NOT_BUILT).not.toContain("PotGuessRecount");
  });

  test("cake_resolve carries the claimed radius as the kit's i128; zero is the default; a negative one is refused", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address);
    for (const radius of [0n, 1n, 123_456_789n, (1n << 127n) - 1n]) {
      const sdk = await T.buildCakeResolve({ owner: at.pot, pot: true, radius });
      const kit = await stubIx(stub("CakeResolve"), who, { radius }, { cake: at.cake, owner: at.pot });
      expect([radius, shape(sdk)]).toEqual([radius, shape(kit)]);
    }
    expect(shape(await T.buildCakeResolve({ owner: at.pot, pot: true }))).toEqual(
      shape(await T.buildCakeResolve({ owner: at.pot, pot: true, radius: 0n })),
    );
    await expect(T.buildCakeResolve({ owner: at.pot, pot: true, radius: -1n })).rejects.toThrow("zero or more");
  });

  test("pot_tally for a recount pass passes no join; a plain tally still needs one", async () => {
    const who = await generateKeyPairSigner();
    const pot = await P.potPda(KEY);
    const recount = await T.buildPotTally({ pot, baker: who.address, answer: 0, from: 0, to: 0, recount: true });
    const plain = await T.buildPotTally({ pot, baker: who.address, answer: 0, from: 0, to: 1 });
    expect(recount.accounts!.length).toBe(plain.accounts!.length - 1);
    await expect(T.buildPotTally({ pot, baker: who.address, answer: 0, from: 0, to: 0 })).rejects.toThrow(
      "at least one",
    );
    await expect(
      T.buildPotTally({ pot, baker: who.address, answer: 0, from: 0, to: 2, recount: true }),
    ).rejects.toThrow("no join");
  });

  test("the join carries the guess in its bytes, whatever the answer; the voucher join too", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const join = await T.buildPotJoin({
      baker: who,
      pot: at.pot,
      answer: 0,
      amount: 1n,
      minReturnBps: 9_000,
      expectedEntryTotal: 0n,
      joinIndex: 0,
      guess: 13_370_000_000n,
    });
    const kit = await stubIx(
      stub("PotJoin"),
      who,
      {
        answer: 0,
        min_return_bps: 9_000,
        expected_entry_total: 0n,
        amount: 1n,
        max_turbo_lamports: 0n,
        guess: 13_370_000_000n,
      },
      { ...at, potJoin: await P.potJoinPda(at.potEntry, 0) },
    );
    expect(shape(join)).toEqual(shape(kit));
  });

  test("the summary names a recount, trusts a join-less tally only on a pot read as a typed guess's, and says a claimed radius", async () => {
    const who = await generateKeyPairSigner();
    const at = await potSlots(who.address, 0);
    const recount = one(await T.buildPotGuessRecount({ pot: at.pot }));
    expect([recount.trusted, recount.text]).toEqual([true, expect.stringContaining("next radius pass")]);
    expect(recount.text).toContain("next radius pass");
    // The summary reads the pot it is given: a pot whose guess state is zero is no guess pot.
    const tally = await T.buildPotTally({ pot: at.pot, baker: who.address, answer: 0, from: 0, to: 0, recount: true });
    expect(one(tally).trusted).toBe(false);
    expect(one(tally).text).toContain("typed guess's recount pass");
    const read = (guessState: number) =>
      ({ pots: new Map([[at.pot, { guessState } as never]]) }) as NonNullable<T.SummaryOptions["context"]>;
    expect(one(tally, read(0)).trusted).toBe(false);
    expect(one(tally, read(1)).trusted).toBe(true);
    expect(one(tally, read(1)).text).toContain("no join record read again");
    // A resolve names the radius it claims and is refused for a Cake the screen read as another format's.
    const resolve = await T.buildCakeResolve({ owner: at.pot, pot: true, radius: 777n });
    expect(one(resolve).trusted).toBe(true);
    expect(one(resolve).text).toContain("claims the radius 777");
    const cakes = (format: R.Format) =>
      ({ cakes: new Map([[at.cake, { format } as never]]) }) as NonNullable<T.SummaryOptions["context"]>;
    expect(one(resolve, cakes(R.Format.Guess)).trusted).toBe(true);
    expect(one(resolve, cakes(R.Format.MultipleChoice)).trusted).toBe(false);
    expect(one(await T.buildCakeResolve({ owner: at.pot, pot: true }), cakes(R.Format.MultipleChoice)).trusted).toBe(
      true,
    );
  });
});

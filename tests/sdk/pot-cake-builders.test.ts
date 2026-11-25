/**
 * Purpose: `cake_record` and `cake_resolve` of a pot's Cake (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1 and 5.1; the fix round,
 *          ORCH 2026-11-25): the Cake of a pot lies at `["pot_cake", pot]`, a kind 19 Cake at `["cake", campaign]`, and the
 *          SDK's builders take `pot: true` for the first; byte for byte the kit's own encoding of the same instruction
 *          (tests/brot/questions-cake-flow.ts), with the owner the pot. Needs no binary.
 *          Filter: `bun test tests/ -t "a pot's Cake builders"`.
 * Version: 0.1.0
 * Sprint:  49 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import * as P from "../brot/program";
import { cakeRecordIx, cakeResolveIx } from "../brot/questions-cake-flow";
import { shape } from "./cake-pairs";

describe("a pot's Cake builders", () => {
  test("the Cake's address is `pot_cake` for a pot and `cake` for a campaign, in record and resolve", async () => {
    const pot = await P.potPda(Uint8Array.from({ length: 32 }, (_, i) => i + 9));
    const proof = (await generateKeyPairSigner()).address;
    const potCake = await P.potCakePda(pot);
    const record = await T.buildCakeRecord({
      owner: pot,
      pot: true,
      what: "baseline",
      subjects: [0, 2],
      accounts: [proof, proof],
    });
    expect(shape(record)).toEqual(shape(cakeRecordIx(potCake, pot, 0, 0b101, [proof, proof])));
    const measure = await T.buildCakeRecord({
      owner: pot,
      pot: true,
      what: "measure",
      subjects: [1],
      accounts: [proof],
    });
    expect(shape(measure)).toEqual(shape(cakeRecordIx(potCake, pot, 1, 0b10, [proof])));
    expect(shape(await T.buildCakeResolve({ owner: pot, pot: true }))).toEqual(shape(cakeResolveIx(potCake, pot)));
    // A kind 19 campaign's Cake stays at `["cake", campaign]`, and the two seeds name two addresses.
    const plain = await T.buildCakeResolve({ owner: pot });
    expect(plain.accounts?.[0]?.address).toBe(await R.cakeAddress(pot));
    expect(await R.cakeAddress(pot)).not.toBe(potCake);
    expect(await R.potCakeAddress(pot)).toBe(potCake);
  });
  test("the summary tells a pot's Cake from a campaign's by the Cake's own address, and refuses any other", async () => {
    const owner = await P.potPda(Uint8Array.from({ length: 32 }, (_, i) => i + 9));
    const proof = (await generateKeyPairSigner()).address;
    const stranger = (await generateKeyPairSigner()).address;
    const devnet = { cluster: "devnet" as const };
    const say = (ix: Instruction) => T.summarizeInstructions([ix], { context: devnet }).items[0]!;
    const swapCake = (ix: Instruction, from: string): Instruction => ({
      ...ix,
      accounts: (ix.accounts ?? []).map((m) => (m.address === from ? { ...m, address: stranger } : m)),
    });
    const record = (pot: boolean) =>
      T.buildCakeRecord({ owner, ...(pot ? { pot } : {}), what: "baseline", subjects: [0], accounts: [proof] });
    const resolve = (pot: boolean) => T.buildCakeResolve({ owner, ...(pot ? { pot } : {}) });
    // With no pot read by the screen, the bytes alone say whose Cake it is.
    expect(say(await record(true))).toMatchObject({ trusted: true, text: expect.stringContaining(`(pot ${owner})`) });
    expect(say(await record(false))).toMatchObject({
      trusted: true,
      text: expect.stringContaining(`(campaign ${owner})`),
    });
    expect(say(await resolve(true)).text).toContain(`of pot ${owner}`);
    expect(say(await resolve(false)).text).toContain(`of campaign ${owner}`);
    // A Cake that is neither seat of the owner named is refused.
    const [potCake, campaignCake] = [await P.potCakePda(owner), await R.cakeAddress(owner)];
    for (const [ix, from] of [
      [await record(true), potCake],
      [await record(false), campaignCake],
      [await resolve(true), potCake],
      [await resolve(false), campaignCake],
    ] as const) {
      const item = say(swapCake(ix, from));
      expect([item.trusted, item.text]).toEqual([false, expect.stringContaining("neither the pot's")]);
    }
  });
});

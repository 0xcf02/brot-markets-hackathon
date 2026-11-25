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
import { generateKeyPairSigner } from "@solana/kit";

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
});

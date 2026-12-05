/**
 * Purpose: the signed-bytes summary of the scaffold's stubs (Sprint 23, A-3): each one left (six since Sprint 26),
 *          shaped exactly as the IDL says, is never trusted and says that the program refuses it until it is built, so
 *          no preparation that summarizes it is `ok`; and `NOT_BUILT` names exactly the IDL's stubs. Needs no binary.
 * Version: 0.0.6 (Sprint 50: the pot's tally, snapshot, settlements and close built, three stubs left; 0.0.5, Sprint 49:
 *          the pot's openings, joins, prize, cancel, review and contest built, eleven stubs left;
 *          0.0.4, Sprint 26: 38 and 39 built; 0.0.3, Sprint 27: 40 to 43 built; 0.0.2, Sprint 25: 33 to 36 built,
 *          after Sprint 24's 37)
 * Sprint:  23 (the scaffold after gate G0); 25; 26; 27; 49; 50
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { BROT_MARKETS_IDL, NOT_BUILT } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { SCAFFOLD, stubIx } from "../brot/stubs-v5";

/** The stubs left: the scaffold's table less what the sprints built (`NOT_BUILT` is checked against the IDL below). */
const STUBS = SCAFFOLD.filter((s) => NOT_BUILT.includes(s.name));

describe("the summary of the scaffold's stubs", () => {
  test("a stub is never trusted: the program refuses it until it is built", async () => {
    const who = await generateKeyPairSigner();
    for (const s of STUBS) {
      const summary = T.summarizeInstructions([await stubIx(s, who)]);
      expect([s.name, summary.trusted, summary.items[0].trusted]).toEqual([s.name, false, false]);
      expect(summary.items[0].text).toContain(`the program refuses ${s.name} until it is built (InstructionNotBuilt)`);
      expect(summary.items[0].text).toContain("do not sign");
    }
  });

  test("NOT_BUILT names exactly the stubs: none (Sprint 55 built 62 and 79, Sprint 52 69, Sprint 50 68 and 70 to 76, Sprint 49 55 to 59, 63 to 67 and 77)", () => {
    const left: number[] = [];
    const built = (n: number) => !left.includes(n);
    const stubs = BROT_MARKETS_IDL.instructions.filter((ix) => !built(ix.discriminant.value)).map((ix) => ix.name);
    expect([...NOT_BUILT]).toEqual(stubs);
    expect(STUBS.map((s) => s.name)).toEqual(stubs);
    expect(stubs).toHaveLength(0);
  });
});

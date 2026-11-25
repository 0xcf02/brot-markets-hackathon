/**
 * Purpose: the signed-bytes summary of the scaffold's stubs (Sprint 23, A-3): each one left (six since Sprint 26),
 *          shaped exactly as the IDL says, is never trusted and says that the program refuses it until it is built, so
 *          no preparation that summarizes it is `ok`; and `NOT_BUILT` names exactly the IDL's stubs. Needs no binary.
 * Version: 0.0.4 (Sprint 26: 38 and 39 built; 0.0.3, Sprint 27: 40 to 43 built; 0.0.2, Sprint 25: 33 to 36 built,
 *          after Sprint 24's 37)
 * Sprint:  23 (the scaffold after gate G0); 25; 26; 27
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import { BROT_MARKETS_IDL, NOT_BUILT } from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { STUBS, stubIx } from "../brot/stubs-v5";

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

  test("NOT_BUILT names exactly the stubs: Sprint 44's 53 to 79 but 78, 53, 54, 60 and 61 (Sprint 47), and 55 to 59, 63 to 67 and 77 (Sprint 49)", () => {
    const built = (n: number) => n < 53 || [53, 54, 60, 61, 78, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 77].includes(n);
    const stubs = BROT_MARKETS_IDL.instructions.filter((ix) => !built(ix.discriminant.value)).map((ix) => ix.name);
    expect([...NOT_BUILT]).toEqual(stubs);
    expect(STUBS.map((s) => s.name)).toEqual(stubs);
    expect(stubs).toHaveLength(11);
  });
});

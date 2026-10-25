/**
 * Purpose: the summary of the v2 config's section setters (Sprint 23): every section an admin signs, in words, from
 *          the bytes the wallet signs, each saying what still reads it (nothing until Sprint 24, but the Loaf tier).
 *          Needs no binary.
 * Version: 0.0.1
 * Sprint:  23 (v5 foundations)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import { sdkSections } from "../brot/flows";

describe("the summary of the config's sections", () => {
  test("every value a section setter signs is in its words", async () => {
    const [admin, other] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    const words = async (ix: Promise<Instruction>) => T.summarizeInstructions([await ix]).lines[0];
    // Sprint 23: the opening's price, split and share are the tier table's, said with every section it sets.
    const sections = sdkSections();
    const tiers = await words(T.buildSetTiers({ admin, tiers: sections.tiers }));
    for (const part of ["Loaf US$500, 90.00% of the price as prize", "the creator's share 1.00% of the entries"]) {
      expect(tiers).toContain(part);
    }
    expect(await words(T.buildSetSchedule({ admin, schedule: sections.schedule }))).toContain("campaigns from 900 s");
    expect(await words(T.buildSetLimits({ admin, limits: sections.limits }))).toContain("at most 3 a campaign");
    const roles = { creditsAuthority: other.address, houseOpener: admin.address, voucherAuthority: other.address };
    expect(await words(T.buildSetRoles({ admin, roles }))).toContain(`house opener ${admin.address}`);
    expect(await words(T.buildSetSwitches({ admin, switches: sections.switches }))).toContain("DbcGraduated");
    const slots = [0n, 0n, 0n, 7n, 0n, 0n, 0n, 0n];
    expect(await words(T.buildSetKindParams({ admin, kindParams: { slots } }))).toContain("slot 3 7");
    expect(tiers).toContain("until Sprint 24 a paid opening pays the Loaf's price");
  });
});

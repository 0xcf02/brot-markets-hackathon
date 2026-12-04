/**
 * Purpose: the summary of the v2 config's section setters (Sprint 23): every section an admin signs, in words, from
 *          the bytes the wallet signs, each saying what still reads it (nothing until Sprint 24, but the Loaf tier).
 *          A section the program refuses (a fourth tier, a byte past the count, a tenth kind) is said so.
 *          Needs no binary.
 * Version: 0.0.4 (Sprint 44: kinds 9 to 19 the devnet build's, a twenty-first refused; 0.0.3, Sprint 43: the eighth
 *          kind named, a ninth refused; the pool-price kind's slots by name; 0.0.2, Sprint 23 review: the refused sections)
 * Sprint:  23 (v5 foundations); 43; 44
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import * as T from "@brot/sdk/tx";

import { sdkFornada, sdkSections } from "../brot/flows";

const words = async (ix: Promise<Instruction>) => T.summarizeInstructions([await ix]).lines[0];

describe("the summary of the config's sections", () => {
  test("every value a section setter signs is in its words", async () => {
    const [admin, other] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
    // Sprint 23: the opening's price, split and share are the tier table's, said with every section it sets.
    const sections = sdkSections();
    const tiers = await words(T.buildSetTiers({ admin, tiers: sections.tiers }));
    for (const part of [
      "Loaf US$500, 85.00% of the price as prize, the creator's share 1.00% of the entries",
      "Batch US$2500, 80.00% of the price as prize, the creator's share 1.20% of the entries",
      "Bakery US$10000, 75.00% of the price as prize, the creator's share 1.50% of the entries",
    ]) {
      expect(tiers).toContain(part);
    }
    expect(await words(T.buildSetSchedule({ admin, schedule: sections.schedule }))).toContain("campaigns from 900 s");
    const limits = await words(T.buildSetLimits({ admin, limits: sections.limits, fornada: sdkFornada() }));
    expect(limits).toContain("at most 3 a campaign");
    // Sprint 30: the Fornada's limits, said with the others.
    expect(limits).toContain("a ticket from US$1 to US$100, converted at each Fornada's creation; no rollover cap");
    const capped = sdkFornada({ rollover_cap_lamports: 5_000_000_000n });
    expect(await words(T.buildSetLimits({ admin, limits: sections.limits, fornada: capped }))).toContain(
      "a rollover cap of 5.000000000 SOL",
    );
    const roles = { creditsAuthority: other.address, houseOpener: admin.address, voucherAuthority: other.address };
    expect(
      T.summarizeInstructions([await T.buildSetRoles({ cluster: "devnet", admin, roles })], {
        context: { cluster: "devnet" },
      }).lines[0],
    ).toContain(`house opener ${admin.address}`);
    expect(await words(T.buildSetSwitches({ admin, switches: sections.switches }))).toContain("DbcGraduated");
    const slots = [0n, 0n, 0n, 7n, 0n, 0n, 0n, 0n];
    expect(await words(T.buildSetKindParams({ admin, kindParams: { slots } }))).toContain(
      "slot 3, the pool-price kind's minimum pool age: 7 s",
    );
    // Sprint 43: a gap cap under 30 s is refused (LimitOutOfRange); a slot past the pool's five is read by none.
    const outside = await words(
      T.buildSetKindParams({ admin, kindParams: { slots: [0n, 0n, 0n, 0n, 10n, 9n, 0n, 0n] } }),
    );
    expect(outside).toContain("slot 4, the pool-price kind's gap cap: 10 s (outside its bound: the program refuses it");
    expect(outside).toContain("slot 5: 9 (read by no reader)");
    // Sprint 24: an opening reads the tier it names, the schedule and the kind switch.
    expect(tiers).toContain("a paid opening names its tier and pays its exact price");
    const schedule = await words(T.buildSetSchedule({ admin, schedule: sections.schedule }));
    expect(schedule).toContain("read by every opening after it; a campaign keeps the windows it opened with");
    const switches = await words(T.buildSetSwitches({ admin, switches: sections.switches }));
    expect(switches).toContain("read by every opening after it; features on:");
  });

  test("a section the program refuses is said so: a fourth tier, a byte past the count, a ninth kind", async () => {
    const admin = await generateKeyPairSigner();
    const loaf = sdkSections().tiers.tiers[0];
    const zero = { priceUsd: 0n, prizeBps: 0, creatorShareBps: 0 };
    const four = await words(T.buildSetTiers({ admin, tiers: { count: 4, tiers: [loaf, loaf, loaf, loaf] } }));
    expect(four).toContain("(4 tiers, more than the 3 the program knows: the program refuses it)");
    const hidden = { count: 1, tiers: [loaf, { ...zero, creatorShareBps: 1 }, zero, zero] };
    expect(await words(T.buildSetTiers({ admin, tiers: hidden }))).toContain(
      "(a slot past the count is not zero: the program refuses it)",
    );
    // Sprint 44: a mask with a bit past the cluster's kinds is refused before it is said (read/clusters.ts); with no
    // cluster named, the mainnet build's mask (kinds 0 to 8) is the one checked.
    const kinds = { kindsEnabled: (1 << 20) | (1 << 9) | 1, featuresEnabled: 0 };
    expect(await words(T.buildSetSwitches({ admin, switches: kinds }))).toContain(
      "the kind mask sets bits 1049088 that the mainnet build refuses (LimitOutOfRange)",
    );
  });
});

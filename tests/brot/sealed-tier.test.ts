/**
 * Purpose: a sealed entry is charged with its own floor and split (`sealed_floor_usd`, `sealed_prize_bps`), never a
 *          tier's (Sprint 23 review): a Loaf tier moved to US$1,000, 70% of prize and 2% of creator share raises the
 *          creation rules' version, and a sealed entry signed at that version still passes at US$500 and splits 90/10,
 *          as before the change; moving the sealed entry's own floor is what refuses US$500.
 *          Filter: `bun test tests/ -t "a tier change leaves the sealed charge alone"`.
 * Version: 0.0.1
 * Sprint:  23 (v5 foundations). Needs the SBF build: `bun run build:program` first.
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_PARAMS, loafOnly, readConfig, tier } from "./flows";
import * as I from "./instructions";
import * as P from "./program";
import { sealedCharge, sealedEntry, sealedState, sealedWorld } from "./sealed-support";
import { expectError, expectOk, send } from "./setup";

describe("the sealed entry's own terms", () => {
  test("a tier change leaves the sealed charge alone; the sealed floor moves it", async () => {
    const { w, admin, campaign, sponsor } = await sealedWorld();
    const before = Number((await readConfig(w)).params_version);
    expectOk(await send(w, [await I.setTiersIx(admin, loafOnly(tier(1_000n, 7_000, 200)))]));
    expect(Number((await readConfig(w)).params_version)).toBe(before + 1);

    // Signed at the new version, US$500 is still above the floor and the split is still 90/10.
    const sent = expectOk(await sealedEntry(w, sponsor, campaign, { side: P.Side.Yes }));
    const { paid, entry, fee } = sealedCharge(500n);
    expect(sent.events[1].data).toMatchObject({ entry_usd: 500n, paid, entry_lamports: entry, fee_lamports: fee });

    // The sealed entry's own floor is what refuses it, and the refusal moves nothing.
    const floor = { ...DEFAULT_PARAMS, sealed_floor_usd: 600n };
    expectOk(await send(w, [await I.setCreationParamsIx(admin, floor)]));
    const kept = await sealedState(w, sponsor.address, campaign);
    const again = { side: P.Side.Yes, joinIndex: 1, expectedEntryTotal: entry };
    expectError(await sealedEntry(w, sponsor, campaign, again), "SealedEntryBelowFloor");
    expect(await sealedState(w, sponsor.address, campaign)).toEqual(kept);
    expectOk(await sealedEntry(w, sponsor, campaign, { ...again, entryUsd: 600n }));
  });
});

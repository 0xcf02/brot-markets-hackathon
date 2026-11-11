/**
 * Purpose: `credits_set` on the binary (V5-PROGRAM-SPEC section 5.2; Sprint 25): the first grant creates the KOL's
 *          `OpeningCredits`, its rent paid by its signer and stored as the record's payer (I14′); a later grant sets the
 *          package, never adds to it (unused credits do not carry over, Ronaldo, 2026-10-25), on the revision it read;
 *          only the admin or the named credits authority grants (a plain team key or a stranger is refused, and a zero
 *          role names nobody); no balance above its tier's ceiling (15, 10, 5); the CREDITS switch, which a grant of
 *          zeros passes (2026-10-26); and `CreditsSet` names every stored value. Runs after the SBF build.
 * Version: 0.1.1 (2026-10-26: a grant of zeros past the CREDITS switch)
 * Sprint:  25 (house campaigns and Levain credits), and the founders' rules after it
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_SWITCHES } from "./flows";
import { CEILING, grant, LEVAIN_EXPIRES, readCredits, rolesWorld, setRoles } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { balance, expectError, expectOk, fundedWallet, rentFor, send } from "./setup";

const RECORD_LEN = 128;

describe("credits_set", () => {
  test("the first grant creates the record, its rent paid by its signer and stored as its payer", async () => {
    const w = await rolesWorld();
    const record = await P.creditsPda(w.kol.address);
    const before = balance(w, w.authority.address);
    const ok = expectOk(await grant(w, w.authority, w.kol.address, { loaf: 5, batch: 1, level: 1 }));
    const rent = rentFor(w, RECORD_LEN);
    expect([before - balance(w, w.authority.address), balance(w, record)]).toEqual([rent, rent]);
    const stored = { creator: w.kol.address, loaf: 5, batch: 1, bakery: 0, level: 1, revision: 1 };
    const payer = { rent_payer: w.authority.address, set_by: w.authority.address, expires_at: LEVAIN_EXPIRES };
    expect(await readCredits(w, w.kol.address)).toMatchObject({ ...stored, ...payer });
    expect(ok.events.map((e) => e.name)).toEqual(["CreditsSet"]);
    const { set_by: _, ...named } = payer;
    expect(ok.events[0].data).toMatchObject({ signer: w.authority.address, ...stored, ...named });
  });

  test("a later grant sets the package (no carry-over), by the admin too, on the revision it read", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 5, batch: 1 }));
    // Level 2's package replaces level 1's: the unused Loaf credits are not added to it.
    expectOk(await grant(w, w.admin, w.kol.address, { loaf: 10, batch: 3, level: 2, expectedRevision: 1 }));
    expect(await readCredits(w, w.kol.address)).toMatchObject({
      ...{ loaf: 10, batch: 3, bakery: 0, level: 2, revision: 2 },
      // The rent payer stays the first granter: only it gets the rent back at the close (I14′).
      ...{ rent_payer: w.authority.address, set_by: w.admin.address },
    });
    // A grant prepared on an earlier revision, or on a record that does not exist yet, is refused.
    for (const expectedRevision of [1, 3]) {
      expectError(await grant(w, w.authority, w.kol.address, { expectedRevision }), "CreditsRevisionMismatch");
    }
    const other = await fundedWallet(w);
    expectError(await grant(w, w.authority, other.address, { expectedRevision: 1 }), "CreditsRevisionMismatch");
    expect(await readCredits(w, other.address)).toBeNull();
  });

  test("only the admin or the credits authority grants: a team key, a stranger, the house opener are refused", async () => {
    const w = await rolesWorld();
    const stranger = await fundedWallet(w);
    for (const signer of [w.team, stranger, w.opener, w.kol]) {
      expectError(await grant(w, signer, w.kol.address), "NotCreditsAuthority");
    }
    expect(await readCredits(w, w.kol.address)).toBeNull();
    // A zero role names nobody: with the credits authority cleared, only the admin grants.
    await setRoles(w, w.admin, { opener: w.opener.address });
    expectError(await grant(w, w.authority, w.kol.address), "NotCreditsAuthority");
    expectOk(await grant(w, w.admin, w.kol.address));
  });

  test("each balance at most its tier's ceiling (15 Loaf, 10 Batch, 5 Bakery); the ceiling itself is granted", async () => {
    const w = await rolesWorld();
    for (const over of [{ loaf: CEILING.loaf + 1 }, { batch: CEILING.batch + 1 }, { bakery: CEILING.bakery + 1 }]) {
      expectError(await grant(w, w.authority, w.kol.address, over), "CreditsAboveCeiling");
    }
    expectOk(await grant(w, w.authority, w.kol.address, { ...CEILING, level: 3 }));
    expect(await readCredits(w, w.kol.address)).toMatchObject({ ...CEILING, level: 3, revision: 1 });
  });

  test("the CREDITS switch: off, no grant; on again, the grant goes through", async () => {
    const w = await rolesWorld();
    const off = { ...DEFAULT_SWITCHES, features_enabled: DEFAULT_SWITCHES.features_enabled & ~16 };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    expectError(await grant(w, w.authority, w.kol.address), "FeatureDisabled");
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, DEFAULT_SWITCHES)]));
    expectOk(await grant(w, w.authority, w.kol.address));
  });

  test("the CREDITS switch off: a grant of zeros still removes a KOL's credits, any other grant waits", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 3, batch: 1 }));
    const off = { ...DEFAULT_SWITCHES, features_enabled: DEFAULT_SWITCHES.features_enabled & ~16 };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    // Spec 1.0.3 section 6.1 (Ronaldo, 2026-10-26): the team can always take credits back.
    const zeros = { loaf: 0, batch: 0, bakery: 0, expectedRevision: 1 };
    expectError(await grant(w, w.authority, w.kol.address, { ...zeros, loaf: 1 }), "FeatureDisabled");
    expectOk(await grant(w, w.authority, w.kol.address, zeros));
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 0, batch: 0, bakery: 0, revision: 2 });
    // A first grant of zeros would create a record: it waits for the switch like any other.
    const stranger = await fundedWallet(w);
    expectError(await grant(w, w.authority, stranger.address, { ...zeros, expectedRevision: 0 }), "FeatureDisabled");
    expect(await readCredits(w, stranger.address)).toBeNull();
  });
});

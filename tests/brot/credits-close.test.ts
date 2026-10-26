/**
 * Purpose: `credits_close` on the binary (V5-PROGRAM-SPEC section 5.2; Sprint 25): a record closes only when every
 *          balance is zero or `expires_at` has passed (`CreditsNotClosable`, at the second's edge); every lamport it
 *          holds, rent and SOL sent by hand, goes to the payer it stores and nowhere else (`RentPayerNotStored`, I14′);
 *          only the admin or the credits authority closes it; `CreditsClosed` names them; a later grant creates the
 *          record anew, its rent paid and stored by that grant's signer; and the CREDITS switch off stops grants, never
 *          the close (spec 6.1). Runs after the SBF build.
 * Version: 0.1.1 (the review round: the close with the switch off)
 * Sprint:  25 (house campaigns and Levain credits)
 */
import { describe, expect, test } from "bun:test";
import { lamports } from "@solana/kit";

import { DEFAULT_SWITCHES } from "./flows";
import { closeCreditsIx, grant, readCredits, rolesWorld, type RolesWorld } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { balance, expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";

const close = async (w: RolesWorld, signer = w.authority, payer = w.authority.address) =>
  send(w, [await closeCreditsIx(signer, w.kol.address, payer)]);

describe("credits_close", () => {
  test("an empty record closes: every lamport to the payer it stores, the record gone, CreditsClosed names them", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 0, batch: 0, bakery: 0 }));
    const record = await P.creditsPda(w.kol.address);
    w.client.svm.airdrop(record, lamports(1_000_000n)); // SOL sent by hand leaves with the rent
    const held = balance(w, record);
    const before = balance(w, w.authority.address);
    const ok = expectOk(await close(w, w.admin));
    expect([balance(w, w.authority.address) - before, balance(w, record)]).toEqual([held, 0n]);
    expect(await readCredits(w, w.kol.address)).toBeNull();
    expect(ok.events.map((e) => e.name)).toEqual(["CreditsClosed"]);
    expect(ok.events[0].data).toMatchObject({
      ...{ signer: w.admin.address, creator: w.kol.address },
      ...{ rent_payer: w.authority.address, rent_returned: held },
    });
  });

  test("a record with credits closes only once expired: refused up to expires_at, closed the second after", async () => {
    const w = await rolesWorld();
    const expiresAt = now(w.client) + 100n;
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 3, expiresAt }));
    expectError(await close(w), "CreditsNotClosable");
    setTime(w.client, expiresAt);
    expectError(await close(w), "CreditsNotClosable");
    setTime(w.client, expiresAt + 1n);
    expectOk(await close(w));
    expect(await readCredits(w, w.kol.address)).toBeNull();
  });

  test("the rent goes only to the stored payer: any other wallet in its slot is refused (RentPayerNotStored)", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 0, batch: 0, bakery: 0 }));
    for (const payer of [w.kol.address, w.admin.address, (await fundedWallet(w)).address]) {
      expectError(await close(w, w.authority, payer), "RentPayerNotStored");
    }
    expect(await readCredits(w, w.kol.address)).not.toBeNull();
  });

  test("only the admin or the credits authority closes: a team key, the house opener, the KOL are refused", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 0, batch: 0, bakery: 0 }));
    for (const signer of [w.team, w.opener, w.kol]) expectError(await close(w, signer), "NotCreditsAuthority");
    // No record at all: the slot's account is not the program's (`WrongOwner`), after the signer's role.
    const other = await fundedWallet(w);
    const missing = await send(w, [await closeCreditsIx(w.authority, other.address, w.authority.address)]);
    expectError(missing, "WrongOwner");
  });

  test("after the close a new grant creates the record anew, its rent paid and stored by that grant's signer", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 0, batch: 0, bakery: 0 }));
    expectOk(await close(w));
    expectOk(await grant(w, w.admin, w.kol.address, { loaf: 2 }));
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 2, revision: 1, rent_payer: w.admin.address });
  });

  test("the CREDITS switch off stops grants, never the close (spec 6.1)", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 0, batch: 0, bakery: 0 }));
    const off = { ...DEFAULT_SWITCHES, features_enabled: DEFAULT_SWITCHES.features_enabled & ~16 };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    expectError(await grant(w, w.authority, w.kol.address, { loaf: 1, expectedRevision: 1 }), "FeatureDisabled");
    expectOk(await close(w));
    expect(await readCredits(w, w.kol.address)).toBeNull();
  });
});

/**
 * Purpose: `user_open_with_credit` on the binary (V5-PROGRAM-SPEC section 5.2; Sprint 25; I7′, I14′, I18): a KOL's
 *          credit opening moves only the three rents, counts as open and consumes one credit of its tier,
 *          once, never below zero; a wallet with no record is refused (`NoCredit`, the whitelist's gate on-chain), as is
 *          a tier with no credit left, a record past `expires_at` (`CreditsExpired`, at the second's edge), a team key
 *          (`TeamKeyOpensHouse`), the CREDITS switch off, the pause, `Tier.None` and a co-creator before
 *          V1; and one wallet cannot spend another's credits (two users). The cancel's burn is in
 *          cancel-campaign.test.ts, the fields the opening copies in open-campaign-v5-fields.test.ts. Runs after the
 *          SBF build.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_PARAMS, DEFAULT_SWITCHES, readConfig } from "./flows";
import { creditOpened, grant, readCredits, rolesWorld, tryCreditOpen } from "./free-openings";
import * as I from "./instructions";
import { rents, tryOpen } from "./opening";
import { switchesIx } from "./vouchers";
import * as P from "./program";
import { balance, expectError, expectOk, fundedWallet, now, send, setTime } from "./setup";

describe("a credit opening", () => {
  test("moves only the rents, counts as open and consumes one credit of its tier (I7′, I14′, I18)", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 2, batch: 1, bakery: 1 }));
    const before = balance(w, w.kol.address);
    const { campaign, vault } = await creditOpened(w, w.kol, { tier: P.Tier.Batch });
    const rent = rents(w);
    expect(before - balance(w, w.kol.address)).toBe(rent.campaign + rent.vault + rent.question);
    expect([balance(w, campaign), balance(w, vault)]).toEqual([rent.campaign, rent.vault]);
    // One Batch credit consumed; the others and the revision untouched (a grant's revision, not a spend's).
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 2, batch: 0, bakery: 1, revision: 1 });
    expect((await readConfig(w)).open_campaigns).toBe(1);
  });

  test("a credit is spent once: the last one of a tier goes, the next opening of it is NoCredit, others still open", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 1, batch: 1, bakery: 0 }));
    await creditOpened(w, w.kol, { tier: P.Tier.Loaf });
    for (const tier of [P.Tier.Loaf, P.Tier.Bakery]) {
      expectError((await tryCreditOpen(w, w.kol, { tier })).sent, "NoCredit");
    }
    await creditOpened(w, w.kol, { tier: P.Tier.Batch });
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 0, batch: 0, bakery: 0 });
  });

  test("no record, no credit opening: the whitelist's gate on-chain (NoCredit)", async () => {
    const w = await rolesWorld();
    expectError((await tryCreditOpen(w, w.kol)).sent, "NoCredit");
    expectError((await tryCreditOpen(w, await fundedWallet(w))).sent, "NoCredit");
  });

  test("open up to expires_at, refused the second after (CreditsExpired), the credit left as it was", async () => {
    const w = await rolesWorld();
    const expiresAt = now(w.client) + 100n;
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 2, expiresAt }));
    setTime(w.client, expiresAt);
    await creditOpened(w, w.kol);
    setTime(w.client, expiresAt + 1n);
    expectError((await tryCreditOpen(w, w.kol)).sent, "CreditsExpired");
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 1 });
  });

  test("two users: a wallet cannot spend another's credits, its own record or none (PdaMismatch)", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 3 }));
    const other = await fundedWallet(w);
    const theirs = await P.creditsPda(w.kol.address);
    const tamper = (ix: Parameters<typeof I.withSlot>[0]) => I.withSlot(ix, 2, { address: theirs });
    expectError((await tryCreditOpen(w, other, {}, { tamper })).sent, "PdaMismatch");
    expectOk(await grant(w, w.authority, other.address, { loaf: 1 }));
    expectError((await tryCreditOpen(w, other, {}, { tamper })).sent, "PdaMismatch");
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 3 });
  });

  test("a team key is refused even with a record of its own: it opens only house campaigns (TeamKeyOpensHouse)", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.team.address, { loaf: 1 }));
    expectError((await tryCreditOpen(w, w.team)).sent, "TeamKeyOpensHouse");
    expect(await readCredits(w, w.team.address)).toMatchObject({ loaf: 1 });
  });

  test("the CREDITS switch and the pause refuse it, the old limit does not; a refused one leaves the record", async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 3 }));
    const off = { ...DEFAULT_SWITCHES, features_enabled: DEFAULT_SWITCHES.features_enabled & ~16 };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    expectError((await tryCreditOpen(w, w.kol)).sent, "FeatureDisabled");
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, DEFAULT_SWITCHES)]));
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError((await tryCreditOpen(w, w.kol)).sent, "OpenWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    expectOk(await send(w, [await I.setCreationParamsIx(w.admin, { ...DEFAULT_PARAMS, max_open_campaigns: 1 })]));
    expectOk((await tryOpen(w, w.creator, { expectedParamsVersion: 1 })).sent);
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 3 });
    // Past `max_open_campaigns` it still opens (no limit since 2026-10-26), and spends its credit.
    expectOk((await tryCreditOpen(w, w.kol, { expectedParamsVersion: 1 })).sent);
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 2 });
  });

  test("Tier.None is no credit (TierUnknown); a co-creator or its split with CO_CREATOR off (FeatureDisabled)", async () => {
    const w = await rolesWorld();
    expectOk(await send(w, [await switchesIx(w.admin, 63)]));
    expectOk(await grant(w, w.authority, w.kol.address, { loaf: 3 }));
    expectError((await tryCreditOpen(w, w.kol, { tier: P.Tier.None })).sent, "TierUnknown");
    // The co-creator's key at bytes 80..112 of the data, its split at 112..114 (the discriminator first).
    for (const at of [80, 112]) {
      const tamper = (ix: Parameters<typeof I.withData>[0]) => {
        const bytes = Uint8Array.from(ix.data ?? []);
        bytes[at] = 1;
        return I.withData(ix, bytes);
      };
      expectError((await tryCreditOpen(w, w.kol, {}, { tamper })).sent, "FeatureDisabled");
    }
    expect(await readCredits(w, w.kol.address)).toMatchObject({ loaf: 3 });
  });
});

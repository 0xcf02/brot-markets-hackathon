/**
 * Purpose: what `house_open_campaign` refuses on the binary (V5-PROGRAM-SPEC section 5.3; Sprint 25), each with its own
 *          error and nothing moved: any signer but the house opener or a team key (`NotHouseOpener`; a zero role leaves
 *          the team keys), the HOUSE switch (`FeatureDisabled`), the pause (I10′), a kind switched off before a kind
 *          outside `house_kinds` (`ReaderKindNotOpen`, then `HouseKindNotAllowed`), and terms changed since the opener
 *          read them (`CreationParamsChanged`). What it moves and stores is in open-campaign-team.test.ts. Runs after
 *          the SBF build.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES, DEFAULT_TIERS, readConfig } from "./flows";
import { houseOpened, rolesWorld, setRoles, tryHouseOpen } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";

const PRICE_BIT = 1 << P.ReaderKind.PriceTouch;

describe("house_open_campaign refuses", () => {
  test("anyone but the house opener or a team key (NotHouseOpener); a zero role leaves the team keys", async () => {
    const w = await rolesWorld();
    for (const signer of [w.admin, w.authority, w.kol, w.creator, await fundedWallet(w)]) {
      const before = balance(w, signer.address);
      const { sent, campaign } = await tryHouseOpen(w, signer);
      expectError(sent, "NotHouseOpener");
      expect([balance(w, signer.address), balance(w, campaign)]).toEqual([before, 0n]);
    }
    await setRoles(w, w.admin, { authority: w.authority.address });
    expectError((await tryHouseOpen(w, w.opener)).sent, "NotHouseOpener");
    await houseOpened(w, w.team);
  });

  test("the HOUSE switch, then the pause: neither opens a house campaign (I10′)", async () => {
    const w = await rolesWorld();
    const off = { ...DEFAULT_SWITCHES, features_enabled: DEFAULT_SWITCHES.features_enabled & ~32 };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    expectError((await tryHouseOpen(w, w.opener)).sent, "FeatureDisabled");
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, DEFAULT_SWITCHES)]));
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError((await tryHouseOpen(w, w.opener)).sent, "OpenWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    await houseOpened(w, w.opener);
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });

  test("a kind switched off (ReaderKindNotOpen) before a kind outside house_kinds (HouseKindNotAllowed)", async () => {
    const w = await rolesWorld();
    const kindOff = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled & ~PRICE_BIT };
    const notHouse = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds & ~PRICE_BIT };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, kindOff)]));
    expectOk(await send(w, [await I.setLimitsIx(w.admin, notHouse)]));
    expectError((await tryHouseOpen(w, w.opener)).sent, "ReaderKindNotOpen");
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, DEFAULT_SWITCHES)]));
    expectError((await tryHouseOpen(w, w.opener)).sent, "HouseKindNotAllowed");
    // The paid opening keeps the kind: `house_kinds` names the house's own kinds only.
    expectOk(await send(w, [await I.setLimitsIx(w.admin, DEFAULT_LIMITS)]));
    await houseOpened(w, w.opener);
  });

  test("terms changed since the opener read them (CreationParamsChanged); read again, it opens", async () => {
    const w = await rolesWorld();
    expectOk(await send(w, [await I.setTiersIx(w.admin, DEFAULT_TIERS)]));
    expectError((await tryHouseOpen(w, w.opener)).sent, "CreationParamsChanged");
    await houseOpened(w, w.opener, { expectedParamsVersion: 1 });
  });
});

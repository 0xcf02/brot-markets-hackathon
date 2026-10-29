/**
 * Purpose: `fornada_create`'s refusals on the binary (V5-PROGRAM-SPEC 1.0.9 sections 4.3 and 5.15; Sprint 30), each
 *          with its own error and nothing created or held: a key that is neither the house opener nor a team key
 *          (`NotHouseOpener`), the FORNADA switch off (`FeatureDisabled`), the pause (`FornadaWhilePaused`), two or six
 *          legs (`FornadaLegCount`), a leg twice (`FornadaLegDuplicate`), a leg not open or past its entry close
 *          (`FornadaLegNotOpen`), a read-only leg (`NotWritable`), a second Fornada at the same id
 *          (`AlreadyInitialized`); and a team key creates one as the house opener does. Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import { describe, expect, test } from "bun:test";
import { AccountRole } from "@solana/kit";

import { buildFornadaCreate } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import {
  finalLeg,
  fornadaSwitchIx,
  fornadaWorld,
  gone,
  legPairs,
  openLegs,
  readFornada,
  tryCreate,
} from "./fornada-kit";
import * as I from "./instructions";
import * as P from "./program";
import { expectError, expectOk, send, setTime } from "./setup";

describe("fornada_create refuses", () => {
  test("anyone but the house opener or a team key; a team key creates one", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    for (const key of [w.creator, w.bakers[0], w.authority, w.admin]) {
      const { sent, fornada } = await tryCreate(w, key, legs);
      expectError(sent, "NotHouseOpener");
      expect(gone(w, fornada)).toBe(true);
    }
    const { sent, fornada } = await tryCreate(w, w.team, legs);
    expectOk(sent);
    expect(readFornada(w, fornada).rent_payer).toBe(w.team.address);
    for (const leg of legs) expect(readCampaign(w, leg).fornada_refs).toBe(1);
  });

  test("the FORNADA switch off, then the pause: nothing created", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    expectOk(await send(w, [await fornadaSwitchIx(w.admin, false)]));
    expectError((await tryCreate(w, w.opener, legs)).sent, "FeatureDisabled");
    expectOk(await send(w, [await fornadaSwitchIx(w.admin, true)]));
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError((await tryCreate(w, w.opener, legs)).sent, "FornadaWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    expectOk((await tryCreate(w, w.opener, legs)).sent);
  });

  test("two or six legs, or a leg twice", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 6);
    expectError((await tryCreate(w, w.opener, legs.slice(0, 2))).sent, "FornadaLegCount");
    expectError((await tryCreate(w, w.opener, legs)).sent, "FornadaLegCount");
    expectError((await tryCreate(w, w.opener, [legs[0], legs[1], legs[0]])).sent, "FornadaLegDuplicate");
    for (const leg of legs) expect(readCampaign(w, leg).fornada_refs).toBe(0);
    expectOk((await tryCreate(w, w.opener, legs.slice(0, 5))).sent);
  });

  test("a leg not open, a leg past its entry close, a read-only leg", async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 4);
    finalLeg(w, legs[3], P.Outcome.No, P.Status.InReview);
    expectError((await tryCreate(w, w.opener, [legs[0], legs[1], legs[3]])).sent, "FornadaLegNotOpen");
    const { sent, fornada } = await tryCreate(w, w.opener, legs.slice(0, 3));
    expectOk(sent);
    // The same id again: the account exists.
    const again = await tryCreate(w, w.opener, legs.slice(0, 3), { id: readFornada(w, fornada).id as bigint });
    expectError(again.sent, "AlreadyInitialized");
    const opened = await openLegs(w, 3);
    const built = await buildFornadaCreate({ opener: w.opener, id: 77_777n, series: 1n, legs: legPairs(w, opened) });
    // The second leg's campaign, after the eight listed slots and the first pair, read-only.
    const accounts = (built.accounts ?? []).map((m, i) => (i === 10 ? { ...m, role: AccountRole.READONLY } : m));
    expectError(await send(w, [{ ...built, accounts }]), "NotWritable");
    setTime(w.client, readCampaign(w, opened[0]).entries_close_at as bigint);
    expectError((await tryCreate(w, w.opener, opened)).sent, "FornadaLegNotOpen");
  });
});

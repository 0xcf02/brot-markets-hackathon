/**
 * Purpose: the two new roles do one thing each (V5-PROGRAM-SPEC section 10; Sprint 25's two-roles tests): the house
 *          opener cannot pause (`NotTeamMember`), review (`NotTeamMember`), grant (`NotCreditsAuthority`) or load a
 *          voucher (the voucher is not built until its sprint: `InstructionNotBuilt`, whoever signs); the credits
 *          authority cannot open for the house (`NotHouseOpener`), pause or review; and a plain team key cannot grant.
 *          Wallet A spending B's credits is in open-with-credit.test.ts. Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 */
import { describe, expect, test } from "bun:test";

import { buildTeamConfirmResult } from "@brot/sdk/tx";

import { readConfig } from "./flows";
import { grant, readCredits, rolesWorld, tryHouseOpen } from "./free-openings";
import * as I from "./instructions";
import { tryOpen } from "./opening";
import { expectError, expectOk, send } from "./setup";
import { STUBS, stubIx } from "./stubs-v5";

const VOUCHER_LOAD = STUBS.find((s) => s.name === "VoucherLoad");

describe("each role does its one thing", () => {
  test("the house opener cannot pause, review, grant or load a voucher", async () => {
    const w = await rolesWorld();
    const { campaign } = await tryOpen(w, w.creator);
    expectError(await send(w, [await I.pauseEntriesIx(w.opener)]), "NotTeamMember");
    expectError(await send(w, [await buildTeamConfirmResult({ teamMember: w.opener, campaign })]), "NotTeamMember");
    expectError(await grant(w, w.opener, w.kol.address), "NotCreditsAuthority");
    if (!VOUCHER_LOAD) throw new Error("the voucher's load is built: test its own role here");
    expectError(await send(w, [await stubIx(VOUCHER_LOAD, w.opener)]), "InstructionNotBuilt");
    expect([(await readConfig(w)).operating_level, await readCredits(w, w.kol.address)]).toEqual([0, null]);
  });

  test("the credits authority cannot open for the house, pause or review; a plain team key cannot grant", async () => {
    const w = await rolesWorld();
    const { campaign } = await tryOpen(w, w.creator);
    expectError((await tryHouseOpen(w, w.authority)).sent, "NotHouseOpener");
    expectError(await send(w, [await I.pauseEntriesIx(w.authority)]), "NotTeamMember");
    expectError(await send(w, [await buildTeamConfirmResult({ teamMember: w.authority, campaign })]), "NotTeamMember");
    expectError(await grant(w, w.team, w.kol.address), "NotCreditsAuthority");
    expectOk(await grant(w, w.authority, w.kol.address));
  });
});

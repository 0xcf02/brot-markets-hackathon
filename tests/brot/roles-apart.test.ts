/**
 * Purpose: the founders' rules after Sprint 25 on the binary (spec 1.0.3 sections 5.1 and 10; Ronaldo, 2026-10-26):
 *          each role key in use is no other role, no team key and not the admin (`RoleOverlap`), whichever of
 *          `admin_set_roles`, `admin_set_team` and `admin_accept_admin` would store the overlap, and a refused change
 *          leaves the config as it was; the admin opens no campaign, paid, credit or house (`AdminOpensNoCampaign`);
 *          and it decides no contest on a campaign it created (`TeamActOnOwnCampaign`). Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  the founders' rules after Sprint 25 (2026-10-26)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { buildAcceptAdmin, buildSetRoles, buildSetTeam, buildTransferAdmin } from "@brot/sdk/tx";

import * as C from "./contest-support";
import { readConfig } from "./flows";
import { grant, rolesWorld, tryCreditOpen, tryHouseOpen, type RolesWorld } from "./free-openings";
import { tryOpen } from "./opening";
import * as P from "./program";
import { expectError, expectOk, fundedWallet, send } from "./setup";

const NONE = P.SYSTEM_PROGRAM_ID;

const setRolesIx = (w: RolesWorld, creditsAuthority: Address, houseOpener: Address, voucherAuthority: Address) =>
  buildSetRoles({ admin: w.admin, roles: { creditsAuthority, houseOpener, voucherAuthority } });

describe("role keys apart", () => {
  test("admin_set_roles refuses a role that is another role, a team key or the admin; zero roles repeat", async () => {
    const w = await rolesWorld();
    const vouchers = (await fundedWallet(w)).address;
    const { authority, opener } = { authority: w.authority.address, opener: w.opener.address };
    const before = (await readConfig(w)).roles;
    const overlapping: [Address, Address, Address][] = [
      [opener, opener, NONE],
      [authority, opener, authority],
      [authority, vouchers, vouchers],
      [w.team.address, opener, NONE],
      [authority, w.team.address, vouchers],
      [authority, opener, w.admin.address],
    ];
    for (const [credits, house, vouchersKey] of overlapping) {
      expectError(await send(w, [await setRolesIx(w, credits, house, vouchersKey)]), "RoleOverlap");
      expect((await readConfig(w)).roles).toEqual(before);
    }
    expectOk(await send(w, [await setRolesIx(w, NONE, NONE, NONE)]));
    expectOk(await send(w, [await setRolesIx(w, authority, opener, vouchers)]));
  });

  test("admin_set_team refuses a role key in the team, and admin_accept_admin a role key as the admin", async () => {
    const w = await rolesWorld();
    for (const role of [w.opener.address, w.authority.address]) {
      const team = [w.team.address, role];
      expectError(await send(w, [await buildSetTeam({ admin: w.admin, team })]), "RoleOverlap");
    }
    expectOk(await send(w, [await buildSetTeam({ admin: w.admin, team: [w.team.address] })]));
    // The transfer only names the key; the overlap is refused when it would become the admin.
    expectOk(await send(w, [await buildTransferAdmin({ admin: w.admin, newAdmin: w.authority.address })]));
    expectError(await send(w, [await buildAcceptAdmin({ newAdmin: w.authority })]), "RoleOverlap");
    expect((await readConfig(w)).admin).toBe(w.admin.address);
    const next = await fundedWallet(w);
    expectOk(await send(w, [await buildTransferAdmin({ admin: w.admin, newAdmin: next.address })]));
    expectOk(await send(w, [await buildAcceptAdmin({ newAdmin: next })]));
    expect((await readConfig(w)).admin).toBe(next.address);
  });
});

describe("the admin opens no campaign and judges none it created", () => {
  test("a paid, credit or house opening signed by the admin is refused (AdminOpensNoCampaign)", async () => {
    const w = await rolesWorld();
    expectError((await tryOpen(w, w.admin)).sent, "AdminOpensNoCampaign");
    // A record in the admin's own name opens nothing either.
    expectOk(await grant(w, w.authority, w.admin.address));
    expectError((await tryCreditOpen(w, w.admin)).sent, "AdminOpensNoCampaign");
    // An admin key also named to the team is still the admin: no house campaign.
    expectOk(await send(w, [await buildSetTeam({ admin: w.admin, team: [w.team.address, w.admin.address] })]));
    expectError((await tryHouseOpen(w, w.admin)).sent, "AdminOpensNoCampaign");
    expectOk((await tryOpen(w, w.creator)).sent);
    expectOk((await tryHouseOpen(w, w.opener)).sent);
  });

  test("the admin decides no contest on a campaign it created (TeamActOnOwnCampaign)", async () => {
    const cw = await C.contestWorld();
    const own = await C.contested(cw, 2, C.NOW + C.HOUR, { creator: cw.admin.address });
    expectError(await C.decide(cw, own, P.ContestDecision.Confirm), "TeamActOnOwnCampaign");
    expectError(await C.decide(cw, own, P.ContestDecision.Void, P.VoidReason.TeamOutsideCause), "TeamActOnOwnCampaign");
  });
});

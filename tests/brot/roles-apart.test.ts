/**
 * Purpose: the founders' rules after Sprint 25 on the binary (spec 1.0.3 sections 5.1 and 10; Ronaldo, 2026-10-26):
 *          each role key in use is no other role, no team key and not the admin (`RoleOverlap`), whichever of
 *          `admin_set_roles`, `admin_set_team`, `admin_transfer_admin` and `admin_accept_admin` would store the
 *          overlap, and a refused change
 *          leaves the config as it was, the admin no team key either; the admin opens no campaign, paid, credit or
 *          house (`AdminOpensNoCampaign`), and decides no contest on a campaign it created (`TeamActOnOwnCampaign`);
 *          and the only team key opens no house campaign, which nobody could judge. Runs after the SBF build.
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
  buildSetRoles({ cluster: "devnet", admin: w.admin, roles: { creditsAuthority, houseOpener, voucherAuthority } });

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

  test("the team holds no role key nor the admin; a new admin is no role key nor a team key", async () => {
    const w = await rolesWorld();
    for (const intruder of [w.opener.address, w.authority.address, w.admin.address]) {
      const team = [w.team.address, intruder];
      expectError(await send(w, [await buildSetTeam({ cluster: "devnet", admin: w.admin, team })]), "RoleOverlap");
    }
    expectOk(await send(w, [await buildSetTeam({ cluster: "devnet", admin: w.admin, team: [w.team.address] })]));
    // The transfer refuses a role key or a team key at once.
    for (const intruder of [w.authority.address, w.team.address]) {
      expectError(
        await send(w, [await buildTransferAdmin({ cluster: "devnet", admin: w.admin, newAdmin: intruder })]),
        "RoleOverlap",
      );
    }
    // A key named while apart, then made a role: the accept refuses it against the config it would write.
    const next = await fundedWallet(w);
    expectOk(await send(w, [await buildTransferAdmin({ cluster: "devnet", admin: w.admin, newAdmin: next.address })]));
    expectOk(await send(w, [await setRolesIx(w, w.authority.address, next.address, NONE)]));
    expectError(await send(w, [await buildAcceptAdmin({ cluster: "devnet", newAdmin: next })]), "RoleOverlap");
    expect((await readConfig(w)).admin).toBe(w.admin.address);
    expectOk(await send(w, [await setRolesIx(w, w.authority.address, w.opener.address, NONE)]));
    expectOk(await send(w, [await buildAcceptAdmin({ cluster: "devnet", newAdmin: next })]));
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
    // The admin is no house opener and no team key, so a house opening is refused before its own check.
    expectError((await tryHouseOpen(w, w.admin)).sent, "NotHouseOpener");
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

describe("a house campaign always has a judge", () => {
  test("the only team key cannot open a house campaign (NotHouseOpener); with a second team key it can", async () => {
    const w = await rolesWorld();
    expectOk(await send(w, [await buildSetTeam({ cluster: "devnet", admin: w.admin, team: [w.team.address] })]));
    expectError((await tryHouseOpen(w, w.team)).sent, "NotHouseOpener");
    // The house opener judges nothing, so it needs no second key; a team key needs one left to judge.
    expectOk((await tryHouseOpen(w, w.opener)).sent);
    const second = await fundedWallet(w);
    expectOk(
      await send(w, [
        await buildSetTeam({ cluster: "devnet", admin: w.admin, team: [w.team.address, second.address] }),
      ]),
    );
    expectOk((await tryHouseOpen(w, w.team)).sent);
  });
});

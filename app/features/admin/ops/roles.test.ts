/**
 * Purpose: the two-roles rules of the team panel (Sprint 33; ops/roles.ts, kols/grant.ts): a team key cannot grant
 *          credits nor load vouchers; on mainnet every credits act and admin setter is a Squads proposal by the admin
 *          and the panel names no credits authority; the only team key cannot open a house campaign; the roles' own
 *          overlap rule (`RoleOverlap`); and a KOL grant built on the record read just before, a removal's zeroing on
 *          its level and expiry, its close only after expiry, and no grant off the whitelist.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { describe, expect, test } from "bun:test";
import type { GlobalConfig, OpeningCredits } from "@brot/sdk/read";

import { closeRefusal, grantOf, grantRefusal, LEVAIN_EXPIRES_AT, zeroingOf } from "../kols/grant";
import { refusalOf, roleOverlap, signingOf, ZERO } from "./roles";

const AT = (c: string) => `${"1".repeat(31)}${c}`;
const [ADMIN, TEAM1, TEAM2, CREDITS, OPENER, VOUCHERS, KOL, OTHER] = ["A", "B", "C", "D", "E", "F", "G", "H"].map(AT);

const config = (
  team: string[],
  roles = { creditsAuthority: CREDITS, houseOpener: OPENER, voucherAuthority: VOUCHERS },
) => ({ admin: ADMIN, team: [...team, ZERO, ZERO, ZERO], teamLen: team.length, roles }) as unknown as GlobalConfig;

describe("who signs what", () => {
  test("a team key cannot grant credits, nor load vouchers; the credits authority can", () => {
    const c = config([TEAM1, TEAM2]);
    expect(refusalOf("credits", TEAM1, c, "devnet")).toBe("A team key cannot grant credits");
    expect(refusalOf("voucherLoad", TEAM2, c, "devnet")).toBe("A team key cannot load vouchers");
    expect(refusalOf("credits", CREDITS, c, "devnet")).toBeNull();
    expect(refusalOf("credits", OTHER, c, "devnet")).toContain("does not hold");
    expect(refusalOf("voucherLoad", VOUCHERS, c, "devnet")).toBeNull();
  });

  test("on mainnet credits and setters are the multisig's proposals; no credits authority is named", () => {
    const c = config([TEAM1, TEAM2]);
    expect(signingOf("credits", c, "mainnet")).toEqual({ by: "proposal", authority: ADMIN });
    expect(signingOf("adminSetter", c, "mainnet")).toEqual({ by: "proposal", authority: ADMIN });
    expect(signingOf("credits", c, "devnet")).toEqual({ by: "wallet", signers: [CREDITS, ADMIN] });
  });

  test("the only team key cannot open a house campaign; with two, either can; the opener always", () => {
    expect(refusalOf("houseOpen", TEAM1, config([TEAM1]), "devnet")).toContain("only team key");
    expect(refusalOf("houseOpen", TEAM1, config([TEAM1, TEAM2]), "devnet")).toBeNull();
    expect(refusalOf("houseOpen", OPENER, config([TEAM1]), "devnet")).toBeNull();
    expect(refusalOf("houseCancel", TEAM1, config([TEAM1]), "devnet")).toBeNull();
  });

  test("each role its own key, none a team key nor the admin", () => {
    const c = config([TEAM1]);
    const roles = { creditsAuthority: CREDITS, houseOpener: OPENER, voucherAuthority: VOUCHERS };
    expect(roleOverlap(roles, c)).toBeNull();
    expect(roleOverlap({ ...roles, houseOpener: CREDITS }, c)).toBe("Each role needs its own key");
    expect(roleOverlap({ ...roles, voucherAuthority: TEAM1 }, c)).toBe("A role key cannot be a team key");
    expect(roleOverlap({ ...roles, creditsAuthority: ADMIN }, c)).toBe("A role key cannot be the admin");
    expect(roleOverlap({ creditsAuthority: ZERO, houseOpener: ZERO, voucherAuthority: ZERO }, c)).toBeNull();
  });
});

describe("a KOL's credits acts", () => {
  const record = { level: 2, expiresAt: 1_900_000_000n, revision: 7, loaf: 3, batch: 1, bakery: 0 } as OpeningCredits;
  const pkg = { level: 3, loaf: 15, batch: 10, bakery: 5 };

  test("a grant is the whole package on the record's revision and expiry; a first one on revision 0", () => {
    expect(grantOf(KOL, pkg, record)).toMatchObject({ ...pkg, expectedRevision: 7, expiresAt: 1_900_000_000n });
    expect(grantOf(KOL, pkg, null)).toMatchObject({ expectedRevision: 0, expiresAt: LEVAIN_EXPIRES_AT });
    expect(new Date(Number(LEVAIN_EXPIRES_AT) * 1_000).toISOString()).toBe("2027-03-16T00:00:00.000Z");
  });

  test("a removal zeroes the record as it is, and closes it only once expired", () => {
    expect(zeroingOf(KOL, record)).toMatchObject({ level: 2, loaf: 0, batch: 0, bakery: 0, expectedRevision: 7 });
    expect(zeroingOf(KOL, null)).toBeNull();
    expect(closeRefusal(record, 1_900_000_000n)).toContain("only once it has expired");
    expect(closeRefusal(record, 1_900_000_001n)).toBeNull();
  });

  test("no grant to a wallet off the whitelist", () => {
    expect(grantRefusal(false, pkg)).toBe("Only a wallet on the KOL whitelist gets credits");
    expect(grantRefusal(true, pkg)).toBeNull();
    expect(grantRefusal(true, { ...pkg, loaf: -1 })).toContain("Whole balances");
  });
});

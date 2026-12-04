/**
 * Purpose: the changes prepared for the multisig, offline: the inputs each change takes (one address, one to five
 *          distinct team keys, none), who signs each (the admin; a team key for the pause), and each instruction
 *          described exactly as the SDK built it: this program, the authority as the only signer, the config
 *          writable, the data in base64 and base58 of the same bytes.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { describe, expect, test } from "bun:test";
import { address, getBase58Encoder, getBase64Encoder } from "@solana/kit";

import { configAddress, ledgerRulesAddress, PROGRAM_ID, type GlobalConfig } from "@/lib/brot";
import { authorityOf, buildChange, describe as describeIx, parseInput } from "./proposal";

const A = address("3EgrFsDDBks8zG31rquNvtP1BR91BVArypwtiBg6XwMz");
const B = address("5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o");
const config = { admin: A, team: [B, A], teamLen: 1 } as unknown as GlobalConfig;

describe("a change prepared for the multisig", () => {
  test("each change takes its own input", () => {
    expect(parseInput("setFeeRecipient", ` ${B} `)).toEqual([B]);
    expect(parseInput("setFeeRecipient", `${A},${B}`)).toEqual({ refused: "Exactly one address" });
    expect(parseInput("transferAdmin", "nope")).toEqual({ refused: "Not a Solana address: nope…" });
    expect(parseInput("setTeam", `${A}, ${B}`)).toEqual([A, B]);
    expect(parseInput("setTeam", `${A} ${A}`)).toEqual({ refused: "An address appears twice" });
    expect(parseInput("setTeam", "")).toEqual({ refused: "From one to 5 addresses" });
    expect(parseInput("pauseEntries", "anything")).toEqual([]);
  });

  test("the admin signs every change but the pause, which the first team key signs", () => {
    expect(authorityOf("setFeeRecipient", config)).toBe(A);
    expect(authorityOf("resumeEntries", config)).toBe(A);
    expect(authorityOf("pauseEntries", config)).toBe(B);
    expect(authorityOf("pauseEntries", { ...config, teamLen: 0 } as GlobalConfig)).toBeNull();
  });

  test("the instruction is described as built: this program, one signer, the config writable", async () => {
    const ix = await buildChange("setFeeRecipient", [B], A);
    const d = describeIx(ix);
    expect(d.program).toBe(PROGRAM_ID);
    expect(d.accounts.filter((a) => a.signer)).toEqual([{ address: A, signer: true, writable: false }]);
    const config = await configAddress();
    expect(d.accounts.find((a) => a.address === config)).toEqual({ address: config, signer: false, writable: true });
    expect(new Uint8Array(getBase64Encoder().encode(d.data_base64))).toEqual(new Uint8Array(ix.data ?? []));
    expect(new Uint8Array(getBase58Encoder().encode(d.data_base58))).toEqual(new Uint8Array(ix.data ?? []));
    const team = describeIx(await buildChange("setTeam", [A, B], A));
    expect(team.accounts.filter((a) => a.signer).map((a) => a.address)).toEqual([A]);
  });

  test("the role changes carry the ledger rules on devnet (the program refuses a poster as a key) and none on mainnet", async () => {
    const rules = await ledgerRulesAddress();
    for (const kind of ["setTeam", "transferAdmin"] as const) {
      const devnet = describeIx(await buildChange(kind, [B], A, "devnet"));
      expect(devnet.accounts.at(-1)).toEqual({ address: rules, signer: false, writable: false });
      const mainnet = describeIx(await buildChange(kind, [B], A, "mainnet"));
      expect(mainnet.accounts.some((a) => a.address === rules)).toBe(false);
      expect(mainnet.accounts.length + 1).toBe(devnet.accounts.length);
    }
    // the site's own cluster (devnet unless the build says mainnet) is the default
    const site = describeIx(await buildChange("setTeam", [B], A));
    expect(site.accounts.at(-1)?.address).toBe(rules);
  });
});

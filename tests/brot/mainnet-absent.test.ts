/**
 * Purpose: I28 on the mainnet binary itself (QUESTION-FORMATS-SPEC 1.0.2 section 12): the question expansion is
 *          absent from it. Instructions 53 to 79 are unknown, kinds 9 to 19 are refused at a paid and at a house
 *          opening, and bits 9 to 19 are refused by `admin_set_switches` and `admin_set_limits`.
 * Version: 0.1.0
 * Sprint:  44 (the fix round). Runs only with BROT_BINARY=mainnet, with the mainnet build copied over
 *          target/deploy/brot_markets.so, as CI's step "Mainnet binary keeps the real graduation floor (LiteSVM)" does;
 *          `bun run test` runs the devnet binary and skips it.
 */
import { describe, expect, test } from "bun:test";
import type { Instruction } from "@solana/kit";

import { expectRefused } from "./admin-helpers";
import { DEFAULT_LIMITS, DEFAULT_SWITCHES, initConfig, readConfig } from "./flows";
import { tryHouseOpen } from "./free-openings";
import * as I from "./instructions";
import { openingWorld, tryOpen } from "./opening";
import * as P from "./program";
import { createWorld, expectError, send } from "./setup";

const MAINNET = process.env.BROT_BINARY === "mainnet";
const EXPANSION = Array.from({ length: 27 }, (_, i) => 53 + i);
const KINDS = Array.from({ length: 11 }, (_, i) => 9 + i);

describe.skipIf(!MAINNET)("the mainnet binary carries no question expansion (I28)", () => {
  test("instructions 53 to 79 are unknown, whatever their data", async () => {
    const w = await createWorld();
    await initConfig(w);
    for (const discriminator of EXPANSION) {
      // The longest argument of the expansion was 492 bytes (house_pot_open, 275 since Sprint 49): a stub would read past its size.
      for (const length of [1, 600]) {
        const data = new Uint8Array(length);
        data[0] = discriminator;
        const ix: Instruction = { programAddress: P.PROGRAM_ID, accounts: [], data };
        try {
          expectError(await send(w, [ix]), "UnknownInstruction");
        } catch (error) {
          throw new Error(`instruction ${discriminator}, ${length} bytes: ${(error as Error).message}`);
        }
      }
    }
  });

  test("kinds 9 to 19 are refused at a paid and at a house opening", async () => {
    const w = await openingWorld();
    for (const kind of KINDS) {
      try {
        expectError((await tryOpen(w, w.creator, { kind })).sent, "UnknownReaderKind");
        expectError((await tryHouseOpen(w, w.team, { kind })).sent, "UnknownReaderKind");
      } catch (error) {
        throw new Error(`kind ${kind}: ${(error as Error).message}`);
      }
    }
    expect((await readConfig(w)).open_campaigns).toBe(0);
  });

  test("bits 9 to 19 are refused by admin_set_switches and admin_set_limits", async () => {
    const w = await createWorld();
    const { admin } = await initConfig(w);
    const before = await readConfig(w);
    for (const kind of KINDS) {
      const switches = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | (1 << kind) };
      await expectRefused(w, `kind bit ${kind} switched on`, await I.setSwitchesIx(admin, switches), "LimitOutOfRange");
      const limits = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | (1 << kind) };
      await expectRefused(w, `house kind bit ${kind}`, await I.setLimitsIx(admin, limits), "LimitOutOfRange");
    }
    // Bit 8, the last kind the base knows, is still taken: the refusals above are the expansion's bits, not all bits.
    const eight = { ...DEFAULT_SWITCHES, kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | (1 << 8) };
    expect((await send(w, [await I.setSwitchesIx(admin, eight)])).ok).toBe(true);
    const after = await readConfig(w);
    expect(after.switches.kinds_enabled).toBe(eight.kinds_enabled);
    expect(after.limits).toEqual(before.limits);
  });
});

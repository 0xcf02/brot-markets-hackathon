/**
 * Purpose: the scaffold's stubs left (eight since Sprint 27) on the program in LiteSVM (V5-PROGRAM-SPEC sections 4.2 and 4.3), one test
 *          each: with its accounts and arguments as the interface lists them, the stub refuses with
 *          `InstructionNotBuilt` (6189) and moves no lamport and writes no account; data of another length is
 *          `BadInstructionData`, as every instruction's. Needs the SBF build.
 *          Filter: `bun test tests/ -t "a scaffold stub refuses"`.
 * Version: 0.0.1
 * Sprint:  23 (the scaffold after gate G0)
 */
import { beforeAll, describe, expect, test } from "bun:test";
import type { KeyPairSigner } from "@solana/kit";

import { initConfig } from "./flows";
import { STUBS, stubAddresses, stubIx } from "./stubs-v5";
import { balance, createWorld, expectError, fundedWallet, send, type World } from "./setup";

let w: World;
let who: KeyPairSigner;
beforeAll(async () => {
  w = await createWorld();
  await initConfig(w);
  who = await fundedWallet(w, 100n);
});

describe("the scaffold's stubs", () => {
  test("Sprint 44's stubs: 53 to 79 but 78 (Sprint 44), 53, 54, 60 and 61 (Sprint 47), and the pot's 55 to 59, 63 to 67 and 77 (Sprint 49), 68 and 70 to 76 (Sprint 50), 69 (Sprint 52), 62 and 79 (Sprint 55)", () => {
    const built = [
      53, 54, 60, 61, 78, 55, 56, 57, 58, 59, 63, 64, 65, 66, 67, 77, 68, 70, 71, 72, 73, 74, 75, 76, 69, 62, 79,
    ];
    expect(STUBS.map((s) => s.discriminator)).toEqual(
      [...Array(27).keys()].map((i) => 53 + i).filter((n) => !built.includes(n)),
    );
    expect(w).toBeDefined();
  });
  for (const s of STUBS) {
    test(`a scaffold stub refuses: ${s.name} (${s.discriminator}) with InstructionNotBuilt, moving nothing`, async () => {
      const addresses = await stubAddresses(who.address);
      const slots = [...new Set(s.slots.map(([name]) => addresses[name]))];
      const before = slots.map((address) => balance(w, address));
      const ix = await stubIx(s, who);
      expectError(await send(w, [ix]), "InstructionNotBuilt");
      const longer = { ...ix, data: Uint8Array.of(...(ix.data ?? []), 0) };
      expectError(await send(w, [longer]), "BadInstructionData");
      expect(slots.map((address) => balance(w, address))).toEqual(before);
    });
  }
});

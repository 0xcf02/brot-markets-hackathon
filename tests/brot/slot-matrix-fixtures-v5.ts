/**
 * Purpose: the slot matrix's baselines for the scaffold's seventeen stubs (Sprint 23, after gate G0; instructions 33 to
 *          49), spread into slot-matrix-fixtures.ts's table: each stub with every slot and argument filled
 *          (./stubs-v5.ts), in a world of its own with Sprint 23's config. The program refuses each, the baseline and
 *          every case alike, with `InstructionNotBuilt` (`DISABLED` in scripts/slot-matrix-spec.ts).
 * Version: 0.0.1
 * Sprint:  23 (the scaffold after gate G0)
 */
import type { Instruction } from "@solana/kit";

import { initConfig } from "./flows";
import { createWorld, fundedWallet, type World } from "./setup";
import { STUBS, stubIx } from "./stubs-v5";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_V5: Record<string, () => Promise<Baseline>> = Object.fromEntries(
  STUBS.map((s): [string, () => Promise<Baseline>] => [
    s.name,
    async () => {
      const w = await createWorld();
      await initConfig(w);
      const who = await fundedWallet(w, 10n);
      return { w, ix: await stubIx(s, who) };
    },
  ]),
);

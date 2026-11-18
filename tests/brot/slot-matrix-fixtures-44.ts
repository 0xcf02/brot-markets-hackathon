/**
 * Purpose: the slot matrix's baseline for `admin_set_formats` (78, QUESTION-FORMATS-SPEC 1.0.2 section 12), spread
 *          into slot-matrix-fixtures.ts's table: the admin setting the formats section's defaults, in a world of its
 *          own. The expansion's 26 stubs need none: the matrix disables them (`InstructionNotBuilt`).
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold)
 */
import type { Instruction } from "@solana/kit";

import { initConfig } from "./flows";
import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import { createWorld, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_44: Record<string, () => Promise<Baseline>> = {
  AdminSetFormats: async () => {
    const w = await createWorld();
    const { admin } = await initConfig(w);
    return { w, ix: await I.setFormatsIx(admin, defaultFormats()) };
  },
};

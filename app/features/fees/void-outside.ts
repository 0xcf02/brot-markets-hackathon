/**
 * Purpose: which sentence the fee page says on the void's outside causes (P-1, QUESTION-FORMATS-SPEC 1.0.2 section
 *          7.10): today's until the config is read and while the Pyth-failure switch is off, the founder's while it is
 *          on [FD 2026-11-24], the switch read as the openings read it (the SDK's `pythFailureSwitchOn`, the mirror of
 *          `switch_of`). Pure; ./void-outside-line.tsx draws it.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 */
import { pythFailureSwitchOn, type GlobalConfig } from "@brot/sdk/read";

import { FEES } from "./copy";

/** The words for `config`: today's until the config is read, and while the switch is off. */
export const voidOutsideText = (config: GlobalConfig | null): string =>
  config !== null && pythFailureSwitchOn(config) ? FEES.voidOutsidePythFailure : FEES.voidOutside;

/**
 * Purpose: a formats section for the SDK's tests (QUESTION-FORMATS-SPEC 1.0.2 section 12) with every field away from
 *          the fail-closed start of `formatsSectionFrom` and inside its bound, in the SDK's camelCase and in the test kit's
 *          snake_case (tests/brot/formats-kit.ts), so the builder and the summary are held to the kit's encoding; and a
 *          config whose section is unset.
 * Version: 0.1.1 (the fix round: `formatsSectionFrom`, `UNSET`)
 * Sprint:  44 (lane qw)
 */
import { defaultFormats } from "../brot/formats-kit";

/** A config whose formats section is unset: its 309-byte reserve all zero, as an upgraded config reads. */
export const UNSET = { reserved: new Uint8Array(309) };

export const FORMATS = {
  formatsEnabled: 0b1_0000_0101,
  publicKinds: 1 << 9,
  publicSources: 0b11,
  feeCapBps: 300,
  priceGraceSecs: 7_200,
  counterGraceSecs: 600,
  cakeMinEntrySecs: 1_800,
  cakeMinWindowSecs: 3_600,
  subjectFloorsUsd: Array.from({ length: 14 }, (_, i) => BigInt(i + 1) * 1_000n),
  maxSubjects: 6,
  maxAnswers: 5,
  priceFailureHouse: true,
};

/** The same section as the kit's `setFormatsIx` takes it. */
export const formatsKit = (): Record<string, unknown> => ({
  ...defaultFormats(),
  ...Object.fromEntries(
    Object.entries(FORMATS).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]),
  ),
});

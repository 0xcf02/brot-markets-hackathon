/**
 * Purpose: `admin_set_formats` (instruction 78, QUESTION-FORMATS-SPEC 1.0.2 section 12), built by the Codama client
 *          from the Shank IDL: the admin replaces the config's formats section (160 bytes of its reserve) in one call,
 *          the whole section at once, and the program checks every code bound (`LimitOutOfRange`) and raises
 *          `params_version`. The devnet build's instruction only: the mainnet build has no instruction 78
 *          (read/clusters.ts), and the summary trusts it only when told the cluster is devnet.
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 *
 * `formatsSection` starts from the section as section 12 writes it fail closed, set but with every format off and
 * nothing public, the graces and minimums at their defaults, every subject floor zero (which refuses the source) and
 * the Pyth-failure switch off: a caller changes only what it means to change. Nothing here switches anything on.
 */
import type { Instruction, TransactionSigner } from "@solana/kit";

import { getAdminSetFormatsInstruction } from "../../idl/generated/instructions";
import type { FormatsSectionArgs } from "../../idl/generated/types";
import { configAddress } from "../../read/pdas";
import { FORMATS_BOUNDS, FORMATS_DEFAULTS } from "../../read/questions-constants";

export type { FormatsSection, FormatsSectionArgs } from "../../idl/generated/types";

/** The section section 12 starts from: set, every format off, nothing public, the defaults, no floor, the switch off. */
export const formatsSection = (changes: Partial<FormatsSectionArgs> = {}): FormatsSectionArgs => ({
  sectionSet: true,
  formatsEnabled: 0,
  publicKinds: 0,
  publicSources: 0,
  feeCapBps: FORMATS_DEFAULTS.feeCapBps,
  priceGraceSecs: FORMATS_DEFAULTS.priceGraceSecs,
  counterGraceSecs: FORMATS_DEFAULTS.counterGraceSecs,
  cakeMinEntrySecs: FORMATS_DEFAULTS.cakeMinEntrySecs,
  cakeMinWindowSecs: FORMATS_DEFAULTS.cakeMinWindowSecs,
  subjectFloorsUsd: Array<bigint>(FORMATS_BOUNDS.subjectFloors).fill(0n),
  maxSubjects: FORMATS_DEFAULTS.maxSubjects,
  maxAnswers: FORMATS_DEFAULTS.maxAnswers,
  priceFailureHouse: false,
  reserved: new Uint8Array(FORMATS_BOUNDS.reserveBytes),
  ...changes,
});

/** `admin_set_formats`: the whole formats section, signed by the admin. */
export async function buildSetFormats(a: {
  admin: TransactionSigner;
  section: FormatsSectionArgs;
}): Promise<Instruction> {
  if (a.section.subjectFloorsUsd.length !== FORMATS_BOUNDS.subjectFloors)
    throw new RangeError(`a subject floor per source: ${FORMATS_BOUNDS.subjectFloors}`);
  if (a.section.reserved.length !== FORMATS_BOUNDS.reserveBytes)
    throw new RangeError(`the section's reserve is ${FORMATS_BOUNDS.reserveBytes} bytes`);
  return getAdminSetFormatsInstruction({ admin: a.admin, config: await configAddress(), formatsSection: a.section });
}

/**
 * Purpose: `admin_set_formats` (instruction 78, QUESTION-FORMATS-SPEC 1.0.2 section 12), built by the Codama client
 *          from the Shank IDL: the admin replaces the config's formats section (160 bytes of its reserve) in one call,
 *          the whole section at once, and the program checks every code bound (`LimitOutOfRange`) and raises
 *          `params_version`. The devnet build's instruction only: the mainnet build has no instruction 78
 *          (read/clusters.ts), and the summary trusts it only when told the cluster is devnet.
 * Version: 0.2.0 (Sprint 44's fix round: the section starts from the stored one, never from defaults it would reset)
 * Sprint:  44 (lane qw; the red team's L-5)
 *
 * Since the setter writes the whole section, a section built from defaults would turn off every field the caller did
 * not name. `formatsSectionFrom` starts from the section the config holds when it is set (the first 160 bytes of its
 * reserve, `formats_raw`), and from section 12's fail-closed start only while it is unset: set, every format off,
 * nothing public, the defaults, every subject floor zero (which refuses the source), the Pyth-failure switch off.
 * Nothing here switches anything on.
 */
import type { Instruction, TransactionSigner } from "@solana/kit";

import type { GlobalConfig } from "../../idl/generated/accounts";
import { getAdminSetFormatsInstruction } from "../../idl/generated/instructions";
import { getFormatsSectionDecoder, type FormatsSection, type FormatsSectionArgs } from "../../idl/generated/types";
import { configAddress } from "../../read/pdas";
import { FORMATS_BOUNDS, FORMATS_DEFAULTS } from "../../read/questions-constants";

export type { FormatsSection, FormatsSectionArgs } from "../../idl/generated/types";

/** The section's length inside the config's reserve, its reserve the last 14 bytes. */
const SECTION_LEN = 160;

/** Section 12's start, for the first set: set, every format off, nothing public, the defaults, no floor, P-1 off. */
const FAIL_CLOSED_START: FormatsSectionArgs = {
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
};

/**
 * The section the config holds, as the program reads it (`GlobalConfig::formats`): `null` while unset (its first
 * byte not 1, its reserve not zero), the program's fail-closed state.
 */
export function storedFormats(config: Pick<GlobalConfig, "reserved">): FormatsSection | null {
  const bytes = Uint8Array.from(config.reserved.slice(0, SECTION_LEN));
  if (bytes.length !== SECTION_LEN || bytes[0] !== 1) return null;
  if (bytes.slice(SECTION_LEN - FORMATS_BOUNDS.reserveBytes).some((byte) => byte !== 0)) return null;
  return getFormatsSectionDecoder().decode(bytes);
}

/** The section to sign: the stored one (or section 12's start while unset) with only `changes` changed. */
export function formatsSectionFrom(
  config: Pick<GlobalConfig, "reserved">,
  changes: Partial<Omit<FormatsSectionArgs, "sectionSet" | "reserved">> = {},
): FormatsSectionArgs {
  const start: FormatsSectionArgs = storedFormats(config) ?? FAIL_CLOSED_START;
  const floors = [...start.subjectFloorsUsd];
  const reserved = new Uint8Array(FORMATS_BOUNDS.reserveBytes);
  return { ...start, subjectFloorsUsd: floors, ...changes, sectionSet: true, reserved };
}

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

/**
 * Purpose: the config's formats section as the program reads it (QUESTION-FORMATS-SPEC 1.0.2 section 12, fail closed):
 *          `storedFormats`, `null` while unset (programs/brot-markets/src/state/config/formats.rs `formats`); and what
 *          it asks of an opening of a kind with a reader of the expansion (readers/expansion.rs `has_reader`,
 *          `source_of`, `formats_for_opening`): the section set (`FormatsSectionUnset`), and for a paid or credit opening
 *          the kind's bit in `public_kinds` and its source's in `public_sources` (`SourceNotPublic`); the house opens
 *          without them. tests/sdk/contract-clock-stake.test.ts holds each to the program's source.
 * Version: 0.1.0 (`storedFormats` moved here from tx/builders/formats.ts, which re-exports it, so `read` checks openings;
 *          `pythFailureSwitchOn`, P-1's switch as the openings read it, for the fee page)
 * Sprint:  44 (lane qw: `storedFormats`); 46 (lane qw: the gate of kinds 9 and 10, the switch)
 */
import type { GlobalConfig } from "../idl/generated/accounts";
import { getFormatsSectionDecoder, ReaderKind, SubjectSource, type FormatsSection } from "../idl/generated/types";
import { refuse } from "./errors";
import { FORMATS_BOUNDS } from "./questions-constants";

/** The section's length inside the config's reserve, its reserve the last 14 bytes. */
export const FORMATS_SECTION_LEN = 160;

/**
 * The section the config holds, as the program reads it (`GlobalConfig::formats`): `null` while unset (its first
 * byte not 1, its reserve not zero), the program's fail-closed state.
 */
export function storedFormats(config: Pick<GlobalConfig, "reserved">): FormatsSection | null {
  const bytes = Uint8Array.from(config.reserved.slice(0, FORMATS_SECTION_LEN));
  if (bytes.length !== FORMATS_SECTION_LEN || bytes[0] !== 1) return null;
  if (bytes.slice(FORMATS_SECTION_LEN - FORMATS_BOUNDS.reserveBytes).some((byte) => byte !== 0)) return null;
  return getFormatsSectionDecoder().decode(bytes);
}

/** The Pyth-failure switch's offset inside the section (`price_failure_house`, after the floors and the two maxima). */
const PRICE_FAILURE_HOUSE_AT = 145;

/**
 * P-1's switch as the openings read it (open_campaign/price_failure.rs `switch_of`): on only when the section is set,
 * its reserve zero, and the byte is exactly 1. The fee page says what a price campaign opened now gets (Sprint 46).
 */
export function pythFailureSwitchOn(config: Pick<GlobalConfig, "reserved">): boolean {
  return storedFormats(config) !== null && config.reserved[PRICE_FAILURE_HOUSE_AT] === 1;
}

/**
 * The expansion's kinds with a reader in the devnet build and the source each reads (`has_reader`, `source_of`):
 * a reader's sprint appends its kind here as the program does there.
 */
export const EXPANSION_READERS: Readonly<Partial<Record<ReaderKind, SubjectSource>>> = {
  [ReaderKind.ClockAtLeast]: SubjectSource.Clock,
  [ReaderKind.StakeShareAtLeast]: SubjectSource.VoteStake,
};

/** `has_reader`. */
export const expansionHasReader = (kind: number): boolean =>
  (EXPANSION_READERS as Partial<Record<number, SubjectSource>>)[kind] !== undefined;

/**
 * `formats_for_opening`: a kind with a reader of the expansion opens only with the section set, and a paid or credit
 * one (`house` false) only with its kind's and its source's `values_public` bits. Kinds 0 to 8 and the kinds still
 * without a reader pass here, to be refused at the reader's step.
 */
export function requireFormatsForOpening(kind: number, config: Pick<GlobalConfig, "reserved">, house: boolean): void {
  if (!expansionHasReader(kind)) return;
  const section = storedFormats(config);
  if (section === null) return refuse("FormatsSectionUnset");
  if (house) return;
  if ((section.publicKinds & (1 << kind)) === 0) refuse("SourceNotPublic");
  const source = (EXPANSION_READERS as Partial<Record<number, SubjectSource>>)[kind];
  const bit = source === undefined ? 0 : 1 << source;
  if ((section.publicSources & bit) === 0) refuse("SourceNotPublic");
}

/**
 * Purpose: the formats section for the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.2 section 12): the values an
 *          `admin_set_formats` call is built with (every format off, nothing public, the specification's defaults),
 *          in the kit's snake_case, and the stored section read back from the config's reserve.
 * Version: 0.1.0
 * Sprint:  44 (the question expansion's scaffold)
 */
import { decode, layoutSize } from "./layouts";
import { FORMATS_SECTION } from "./structs-questions";

/** Where the section sits in the 1,024-byte config: the first 160 bytes of its reserve. */
export const FORMATS_AT = 715;

/** Section 12's defaults, every floor at US$50,000 (zero would refuse the source). */
export function defaultFormats(): Record<string, unknown> {
  return {
    section_set: true,
    formats_enabled: 0,
    public_kinds: 0,
    public_sources: 0,
    fee_cap_bps: 500,
    price_grace_secs: 86_400,
    counter_grace_secs: 300,
    cake_min_entry_secs: 900,
    cake_min_window_secs: 900,
    subject_floors_usd: Array.from({ length: 14 }, () => 50_000n),
    max_subjects: 10,
    max_answers: 8,
    price_failure_house: false,
  };
}

/** The section the config holds, decoded. */
export function storedFormats(config: Uint8Array): Record<string, any> {
  if (config.length < FORMATS_AT + layoutSize(FORMATS_SECTION)) throw new Error("not a config");
  return decode(FORMATS_SECTION, config, FORMATS_AT);
}

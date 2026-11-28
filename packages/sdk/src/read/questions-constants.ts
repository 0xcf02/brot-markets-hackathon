/**
 * Purpose: the question expansion's compiled numbers a client needs (QUESTION-FORMATS-SPEC 1.0.2 sections 3.4, 4, 6, 7,
 *          11 and 12), by their names in programs/brot-markets/src/constants/questions.rs: the Cake's and the pot's
 *          capacities and flags, the devnet build's kind mask, the formats section's code bounds and defaults, and the
 *          constants of the Cake, the pot and the curve. tests/sdk/contract-questions.test.ts compares every one with
 *          the program's source, so neither moves alone. The devnet build's numbers: the mainnet build compiles none
 *          of them (./clusters.ts).
 * Version: 0.1.1 (Sprint 45: `FORMATS_READ` on, P-1's copy at opening reading the section's switch)
 * Sprint:  44 (the question expansion's scaffold, lane qw); 45
 */

/** Every integer of constants/questions.rs, by its Rust name ([FD], [PROP] and [AC] as that file labels them). */
export const QUESTION_CONSTANTS = {
  CAKE_MAX_SUBJECTS: 10,
  CAKE_MAX_ANSWERS: 8,
  POT_MAX_SPONSORS: 3,
  LEDGER_ALLOWLIST_LEN: 4,
  CAKE_FLAG_HOUSE_DEMO: 1,
  CAKE_FLAG_LEDGER: 2,
  CAKE_FLAG_MANIPULABLE: 4,
  POT_FLAG_HOUSE: 1,
  POT_FLAG_CREDIT: 2,
  POT_FLAG_USDC: 4,
  KNOWN_KIND_BITS: 1_048_575,
  EXPANSION_KIND_BITS: 1_048_064,
  KNOWN_FORMAT_BITS: 511,
  KNOWN_SOURCE_BITS: 16_383,
  FEE_CAP_BPS_MIN: 100,
  FEE_CAP_BPS_MAX: 500,
  PRICE_GRACE_SECS_MIN: 3_600,
  PRICE_GRACE_SECS_MAX: 172_800,
  COUNTER_GRACE_SECS_MIN: 120,
  COUNTER_GRACE_SECS_MAX: 3_600,
  CAKE_MIN_SECS_FLOOR: 900,
  CAKE_MIN_SECS_CEILING: 31_536_000,
  SUBJECT_FLOOR_USD_MAX: 1_000_000_000,
  MAX_SUBJECTS_MIN: 1,
  MAX_ANSWERS_MIN: 2,
  FEE_CAP_BPS_DEFAULT: 500,
  PRICE_GRACE_SECS_DEFAULT: 86_400,
  COUNTER_GRACE_SECS_DEFAULT: 300,
  CAKE_MIN_SECS_DEFAULT: 900,
  CAKE_RESOLVE_LIMIT_SECS: 2_592_000,
  POT_FINALIZE_LIMIT_SECS: 2_592_000,
  GUESS_SHARE_BPS: 1_000,
  ENTRY_FLAG_WITHIN: 4,
  ENTRY_FLAG_WITHIN_B: 8,
  GUESS_COUNT_MIN_MULTIPLE: 10,
  GUESS_COUNT_FLOOR: 2,
  GUESS_FLAG_ALL_COUNT: 1,
  GUESS_FLAG_PAIR: 2,
  GUESS_FLAG_B_CONFIRMED: 4,
  GUESS_STATE_RUNNING: 1,
  GUESS_STATE_FAILED: 2,
  GUESS_STATE_CONFIRMED: 3,
  WEIGHT_FULL_BPS: 10_000,
  WEIGHT_END_BPS: 500,
  WEIGHT_FLOOR_BPS: 1,
  CLOCK_MIN_SLOT_MS: 200,
  CLOCK_MAX_SLOT_MS: 1_000,
  CLOCK_LATE_SLOTS: 150,
  CLOCK_MARGIN_SECS: 60,
  MINUTE_GRID_SECS: 60,
  QUESTION_GRID_SECS: 300,
  BOOK_CLOSE_AFTER_DEADLINE_SECS: 3_600,
  R3_REVIEW_MIN_SECS: 86_400,
  EQUITY_WINDOW_START_SECS: 52_200,
  EQUITY_WINDOW_END_SECS: 72_000,
  GOLD_WINDOW_START_SECS: 0,
  GOLD_WINDOW_END_SECS: 72_000,
  // Sprint 53: kinds 11 to 14 (the minimum distances, the time-launch bound, the kinds whose house campaigns are demonstrations).
  MIN_DISTANCE_BPS_DAMM_FEES: 100,
  MIN_DISTANCE_BPS_AMM_LOCK: 100,
  MIN_DISTANCE_BPS_CLMM_FEES: 100,
  DBC_MIN_UNIX_START: 1_600_000_000,
  HOUSE_DEMO_FIRST_KIND: 9,
  HOUSE_DEMO_LAST_KIND: 18,
  // Sprint 53's fix round: a house campaign of kinds 9 to 19 is no leg of a Fornada.
  HOUSE_DEMO_CAKE_KIND: 19,
} as const;

const C = QUESTION_CONSTANTS;

/**
 * Whether an instruction of this build reads the formats section: since Sprint 45, P-1's copy at the three openings
 * (`open_campaign/price_failure.rs`, `switch_of`) reads its Pyth-failure switch; since Sprint 46 the openings of kinds 9
 * and 10 read whether it is set and their public bits (`open_campaign/flow.rs`, `readers/expansion.rs`); the pots and
 * the Cakes come with their sprints. Sprint 44 stored it (`admin_set_formats`); the signed-bytes summary
 * says what reads it (tx/summary-formats.ts), so it never promises an effect the build lacks.
 */
export const FORMATS_READ: boolean = true;

/**
 * The formats section's code bounds (`FormatsSection::validate`, state/config/formats/bounds.rs), in its field order:
 * each is its own check, refused with `LimitOutOfRange`. The section is 160 bytes, its last 14 a reserve that must be
 * zero (`formats_section_reserve`).
 */
export const FORMATS_BOUNDS = {
  knownFormatBits: C.KNOWN_FORMAT_BITS,
  /** `public_kinds` may set kinds 9 to 19 only: today's kinds open by their own rules. */
  publicKindBits: C.EXPANSION_KIND_BITS,
  knownSourceBits: C.KNOWN_SOURCE_BITS,
  feeCapBps: { min: C.FEE_CAP_BPS_MIN, max: C.FEE_CAP_BPS_MAX },
  priceGraceSecs: { min: C.PRICE_GRACE_SECS_MIN, max: C.PRICE_GRACE_SECS_MAX },
  counterGraceSecs: { min: C.COUNTER_GRACE_SECS_MIN, max: C.COUNTER_GRACE_SECS_MAX },
  cakeMinSecs: { min: C.CAKE_MIN_SECS_FLOOR, max: C.CAKE_MIN_SECS_CEILING },
  subjectFloorUsdMax: C.SUBJECT_FLOOR_USD_MAX,
  maxSubjects: { min: C.MAX_SUBJECTS_MIN, max: C.CAKE_MAX_SUBJECTS },
  maxAnswers: { min: C.MAX_ANSWERS_MIN, max: C.CAKE_MAX_ANSWERS },
  /** One floor per `SubjectSource`, 0 to 13; a zero refuses the source (section 6.0). */
  subjectFloors: 14,
  reserveBytes: 14,
} as const;

/** What `admin_set_formats` is built with when nothing else is said (section 12): set, every format off, nothing public. */
export const FORMATS_DEFAULTS = {
  feeCapBps: C.FEE_CAP_BPS_DEFAULT,
  priceGraceSecs: C.PRICE_GRACE_SECS_DEFAULT,
  counterGraceSecs: C.COUNTER_GRACE_SECS_DEFAULT,
  cakeMinEntrySecs: C.CAKE_MIN_SECS_DEFAULT,
  cakeMinWindowSecs: C.CAKE_MIN_SECS_DEFAULT,
  maxSubjects: C.CAKE_MAX_SUBJECTS,
  maxAnswers: C.CAKE_MAX_ANSWERS,
} as const;

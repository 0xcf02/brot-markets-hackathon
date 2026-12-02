/**
 * Purpose: every constant of the keeper's day, in ONE object (Sprint 54, lane qs, the day's stage 1; design v2 section 0). Each is a [PROP]: none is
 *          fixed until Ronaldo's two measurements (M-A: a day of the server's `rpc-minute` journal; M-B: the provider's dashboard) are in, so no
 *          other file names a number of the day: they read `DAY_PROPS`, and a test reads it too. Nothing here is a number a walk found.
 *          Stage 2's constants (the breakers' counts, `PAY_SLICE`, `HELD_SIMS`, the alert lines of the payouts) are not here: they are written when
 *          their rules are. `A` (`KEEPER_DAY_CALLS`) is not here: it is the one setting the arithmetic is written in (day-config.ts).
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */

export const DAY_MS = 86_400_000;
export const DAY_SECS = 86_400;

export const DAY_PROPS = {
  /** [PROP] calls of A never planned (M-A: the largest minute of two senders at once). */
  GUARD: 300,
  /** [PROP] `TX_MAX` = `batchMax` + this: simulations, fees, blockhash, 3 times the one cap on sends (send.ts), a last status, 6 reads tried 3 times (design R4, L1). */
  TX_EXTRA: 57,
  /** [PROP] calls a landed transaction is reserved at (6.73 counted by the Sprint 53 red team, rounded up). */
  EST_TX: 7,
  /** [PROP] the units one call costs, by method; any method not named costs 1 (M-B: Helius's dashboard). */
  WEIGHTS: {} as Readonly<Record<string, number>>,
  WEIGHT_DEFAULT: 1,
  /** [PROP] the floor rate before it is measured: 2 calls per 15 s (M-A: the server's greatest hourly floor). */
  R_BOOT: 2 / 15,
  /** [PROP] the greatest `r` (calls a second) a file may hold and be believed: 10 a second is 864,000 a day, near the dearest allowance (day-config.ts). */
  R_MAX: 10,
  /** [PROP] the greatest count (a lane, or `used`) a file may hold and be believed; a crash loop of a day is under 120,000 (the Sprint 53 red team). */
  FILE_MAX_CALLS: 10_000_000,
  /** [PROP] cycles the floor rate is measured over (M-A). */
  RATE_CYCLES: 20,
  /** [PROP] a stored `r` is trusted at boot only when younger than this many seconds. */
  R_FRESH_SECS: 900,
  /** [PROP] the reserve at midnight for work the view cannot show yet (M-A: the greatest W + N + D of a day). */
  DUTY_CALLS: 1_500,
  /** [PROP] the least of that reserve (M-A). */
  DUTY_MIN: 200,
  /** [PROP] a far D item waits only if due after next midnight + this. */
  DUTY_SLACK_SECS: 7_200,
  /** [PROP] lane D calls a day that ALL last-day pots share (Ronaldo, open question 3). */
  GRANT_CALLS: 700,
  /** [PROP] pages left at which a count is "the last count". */
  LAST_PAGES: 24,
  /** [PROP] the least share of a waiting pot is this many `TX_MAX`. */
  SHARE_MIN_TX: 10,
  /** [PROP] what the view shows is reserved at (design R3, [ARITHMETIC] by the Sprint 53 red team's counts): an open campaign due today, a pool window's
   *  track, an armed Clock duty, an armed crossing, and a listing's own calls. */
  CALLS_OPEN_DUE: 6,
  CALLS_POOL_TRACK: 6,
  CALLS_CLOCK_DUTY: 46,
  CALLS_CROSSING: 126,
  CALLS_LISTING: 2,
  /** [PROP] settle rounds one finalized campaign's payouts are reserved at (the design writes "2 x rounds" and does not say how many). */
  PAY_ROUNDS: 3,
  /** [PROP] extra entries counted on a campaign's payouts (the fee, the prize, the close, the creator's share). */
  PAY_EXTRA_ITEMS: 4,
  /** [PROP] the file's write intervals: every this many counted calls, and every this many seconds. */
  DAY_WRITE_CALLS: 25,
  DAY_WRITE_SECS: 60,
  /** [PROP] calls added at a boot for what the last life made after its last write. */
  RESTART_PAD: 25,
  /** [PROP] the age past which a file with no clean-stop mark is stale. */
  STALE_SECS: 120,
  /** [PROP] the two witnesses of a roll: the chain within this of the machine; or a skew steady for SKEW_STABLE_SECS over SKEW_SPAN_SECS. */
  DAY_CLOCK_SLACK_SECS: 600,
  SKEW_STABLE_SECS: 60,
  SKEW_SPAN_SECS: 3_600,
  /** [PROP] N9: a steady skew counts only within this of the skew stored at the last roll (a lag drifts slowly; a stepped clock does not). */
  SKEW_ANCHOR_SECS: 1_800,
  /** [PROP] a life shorter than this, ended without a clean stop, is a crash; MORE than SAFE_BOOTS of them in a day (the seventh) and the boot after it is in safe mode (day-file.ts: `shortLives > SAFE_BOOTS`; the code wins over the design's wording). */
  SHORT_LIFE_SECS: 600,
  SAFE_BOOTS: 6,
} as const;

/** The calls one transaction may cost, as the design writes it: `batchMax` simulations plus 57 (67 at 10, 69 at 12). */
export const txMax = (batchMax: number): number => batchMax + DAY_PROPS.TX_EXTRA;

/**
 * The least allowance the arithmetic can hold at a batch: `GUARD` + `DUTY_CALLS` + `TX_MAX` = 300 + 1,500 + `batchMax` + 57: 1,867 at batch 10 (the
 * keeper's default), 1,869 at batch 12 (the most it allows). Computed from the keeper's own `batchMax`, never one figure for every batch.
 */
export const minAllowance = (batchMax: number): number => DAY_PROPS.GUARD + DAY_PROPS.DUTY_CALLS + txMax(batchMax);

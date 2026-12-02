/**
 * Purpose: what kind 14 (`DbcGraduatedWithin`, "does curve C graduate within H of its launch?") reads beside kind 5's pool and
 *          config: the launch (`VirtualPool.activation_point`, a Unix second only when the config's `activation_type` is 1),
 *          the window H the campaign's target holds, the window's end, and whether a curve's own stamp lies in the window.
 *          Mirrors programs/brot-markets/src/readers/dbc_within.rs.
 * Version: 0.1.1 (Sprint 54's fix round: the byte is proven on two devnet configs; 0.1.0)
 * Sprint:  54 (lane qw; the reader was built in Sprint 53)
 *
 * Proven on two real devnet configs since Sprint 54, as the program says (`dbc_within.rs`): a 1 at byte 234 of a 1,048-byte
 * `PoolConfig` whose pool launches by time; the four captured mainnet configs hold 0 there (their pools start by slot). The opening
 * reads the config's type (`CurveStartsBySlot`); resolution and the join lock have no config, so they read the launch alone and
 * refuse a value below `DBC_MIN_UNIX_START` as a slot (`ReaderBadLayout`).
 */
import { refuse } from "../errors";
import { I64_MAX } from "../math/integers";
import { QUESTION_CONSTANTS } from "../questions-constants";
import { Cursor } from "./cursor";

/** `VirtualPool.activation_point`, a u64: the launch in the config's activation type. */
export const ACTIVATION_POINT_AT = 296;
/** `PoolConfig.activation_type`, a u8: 0 slot, 1 Unix second. */
export const ACTIVATION_TYPE_AT = 234;
/** Kind 14's window, in seconds: a minute to a year (`DBC_WINDOW_MIN_SECS`, `DBC_WINDOW_MAX_SECS`). */
export const DBC_WINDOW_MIN_SECS = 60n;
export const DBC_WINDOW_MAX_SECS = 31_536_000n;

/** `launch_of`: the pool's launch as a Unix second (`ReaderBadLayout` for a slot or a value no i64 holds). */
export function launchOf(pool: Uint8Array): bigint {
  const cursor = new Cursor(pool);
  cursor.skip(ACTIVATION_POINT_AT);
  const point = cursor.u64();
  if (point < BigInt(QUESTION_CONSTANTS.DBC_MIN_UNIX_START) || point > I64_MAX) refuse("ReaderBadLayout");
  return point;
}

/** `started_by_time`: the config sets the launch by time (`CurveStartsBySlot`). */
export function requireStartedByTime(config: Uint8Array): void {
  if (config[ACTIVATION_TYPE_AT] !== 1) refuse("CurveStartsBySlot");
}

/** `window_end`: the window in bounds (`WindowOutOfRange`), then the launch plus the window (an i64: `MathOverflow`). */
export function windowEnd(launch: bigint, window: bigint): bigint {
  if (window < DBC_WINDOW_MIN_SECS || window > DBC_WINDOW_MAX_SECS) refuse("WindowOutOfRange");
  const end = launch + window;
  return end > I64_MAX ? refuse("MathOverflow") : end;
}

/** `stamp_in_window`: the stamp the pool wrote lies in `[launch, end]`; a stamp of zero is no time. */
export const stampInWindow = (stamp: bigint, launch: bigint, end: bigint): boolean =>
  stamp !== 0n && stamp >= launch && stamp <= end;

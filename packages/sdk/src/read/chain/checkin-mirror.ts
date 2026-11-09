/**
 * Purpose: the check-in mirror's record (`CheckinMirror`), read as `readers/checkin_mirror/record.rs` reads it, the
 *          same checks in the same order and the same errors: owner SPL Record, the SPL Record header (version 1, the
 *          mirror's key as authority), layout 1, source Tabi, a length that matches the days, then the day the
 *          deadline closes: its count and the mirror's last mainnet observation.
 * Version: 0.1.0
 * Sprint:  the IslandDAO check-in mirror (2026-11-06)
 */
import { refuse } from "../errors";

export const SPL_RECORD_PROGRAM = "recr1L3PCGKLbckBqMNcJhuuyU1zgo8nBhfLVsJNwr5";
export const TABI_EVENTS_PROGRAM = "tabiZjsKYe5rs8fMM7FonZaw3pVBpiWMosB25eN6RrU";
/** constants.rs `CHECKIN_MIRROR_AUTHORITY`. */
export const CHECKIN_MIRROR_AUTHORITY = "CYL5Dkz6maPWNNpSCfGtJajvpt8nXcePaMKceiVvgbZr";
/** constants.rs `CHECKIN_MIRROR_MAX_LAG_SECONDS` and `CHECKIN_MIRROR_STALE_SECONDS`. */
export const CHECKIN_MIRROR_MAX_LAG_SECONDS = 900n;
export const CHECKIN_MIRROR_STALE_SECONDS = 21_600n;

const HEADER_LEN = 33;
const DAYS_AT = 112;
const DAY_LEN = 34;
const DAY_SECONDS = 86_400n;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export type MirrorDay = { day: number; count: number; observedUnix: bigint };

function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

/** `day_of`: the day a deadline closes, or `DeadlineNotDayEnd`. */
export function mirrorDayOf(start: bigint, days: number, deadline: bigint): number {
  const span = deadline - start;
  if (span <= 0n || span % DAY_SECONDS !== 0n) refuse("DeadlineNotDayEnd");
  const day = span / DAY_SECONDS - 1n;
  if (day >= BigInt(days)) refuse("DeadlineNotDayEnd");
  return Number(day);
}

/** The deadline of a campaign on day `day` of an event that starts at `start`: the first second after the day. */
export function mirrorDeadline(start: bigint, day: number): bigint {
  return start + BigInt(day + 1) * DAY_SECONDS;
}

/** The event's start and its day count, from a record already checked by `readMirrorDay`'s first steps. */
export function readMirrorEvent(owner: string, data: Uint8Array): { start: bigint; days: number } {
  checkHeader(owner, data);
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const days = data[HEADER_LEN + 81] === 0 ? 256 : data[HEADER_LEN + 81]!;
  if (data.length !== HEADER_LEN + DAYS_AT + DAY_LEN * days) refuse("ReaderBadLayout");
  return { start: v.getBigUint64(HEADER_LEN + 65, true), days };
}

function checkHeader(owner: string, data: Uint8Array): void {
  if (owner !== SPL_RECORD_PROGRAM) refuse("ReaderWrongOwner");
  if (data.length < HEADER_LEN + DAYS_AT) refuse("ReaderBadLayout");
  if (data[0] !== 1) refuse("ReaderBadLayout");
  if (base58(data.subarray(1, 33)) !== CHECKIN_MIRROR_AUTHORITY) refuse("MirrorAuthorityMismatch");
  if (data[HEADER_LEN] !== 1) refuse("ReaderBadLayout");
  if (base58(data.subarray(HEADER_LEN + 1, HEADER_LEN + 33)) !== TABI_EVENTS_PROGRAM) refuse("ReaderBadLayout");
}

/** `read_day`. */
export function readMirrorDay(owner: string, data: Uint8Array, deadline: bigint): MirrorDay {
  const { start, days } = readMirrorEvent(owner, data);
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const observedUnix = v.getBigInt64(HEADER_LEN + 96, true);
  const day = mirrorDayOf(start, days, deadline);
  const count = v.getUint16(HEADER_LEN + DAYS_AT + DAY_LEN * day, true);
  return { day, count, observedUnix };
}

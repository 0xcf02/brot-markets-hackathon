/**
 * Purpose: the keeper's day, kept across a restart (Sprint 54, lane qs, the day's stage 1; design v2 R6 with the second red team's N8). One small file
 *          (`KEEPER_DAY_STATE`, written to a temporary name then renamed, mode 0600) holds the day's count, its lanes, `r`, the skew of the last roll, the
 *          last write's time, the life's boot time, the short lives of the day and a CLEAN-STOP mark. It is written AT BOOT before the first RPC call
 *          (the count restored plus a pad: `RESTART_PAD` and `max(r, R_BOOT)` for the seconds since the last write, a clean stop's pad being the first
 *          alone), every `DAY_WRITE_CALLS` counted calls, every `DAY_WRITE_SECS` seconds, at a roll and on SIGTERM (which sets the mark). A file of today
 *          with no mark and older than `STALE_SECS` is `state_stale` (a process that was ALIVE and could not write, or a long outage); WITH the mark it is
 *          never stale, whatever its age inside the same UTC day (N8: a two-minute stop or a reboot must not cost the day). A file that is missing, cannot
 *          be parsed, belongs to another program or cluster, or is of a newer version is `state_lost`; an older version is MIGRATED field by field, never
 *          lost. A life that ended with no mark within `SHORT_LIFE_SECS` of its boot is a short life; at the boot after the seventh in a day the word `boots` says
 *          safe mode. In stage 1 every one of these is a WORD (call-day.ts): nothing shuts and nothing holds.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { CallDay, DaySnapshot, Lanes } from "./call-day";
import { emptyLanes, LANES } from "./call-day";
import { DAY_PROPS as P } from "./day-props";
import { dayOf } from "./day-roll";

export const FILE_VERSION = 1;
export type DayFileData = DaySnapshot & {
  version: number;
  program: string;
  cluster: string;
  writtenAtMs: number;
  bootAtMs: number;
  shortLives: number;
  cleanStop: boolean;
};
export type FileIo = { read(path: string): string | null; write(path: string, text: string): void };

export const nodeIo: FileIo = {
  read(path) {
    try {
      return readFileSync(path, "utf8");
    } catch (error) {
      if ((error as { code?: string }).code === "ENOENT") return null;
      throw error;
    }
  },
  write(path, text) {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, text, { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, path);
  },
};

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** Older versions, one step each: version N's raw object to version N+1's. Version 0 (day, used and the write time only) is the first. */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  0: (raw) => ({ ...raw, version: 1, lanes: raw.lanes ?? { ...emptyLanes(), F: raw.used }, bootAtMs: raw.bootAtMs ?? raw.writtenAtMs, cleanStop: raw.cleanStop ?? false, shortLives: raw.shortLives ?? 0 }),
};

/** The file's text as data, migrated; null when it cannot be (unparseable, another shape, or a version this build does not know). */
export function parseDayFile(text: string, program: string, cluster: string): DayFileData | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  let r = raw as Record<string, unknown>;
  if (!Number.isInteger(r.version) || (r.version as number) < 0 || (r.version as number) > FILE_VERSION) return null;
  while ((r.version as number) < FILE_VERSION) r = MIGRATIONS[r.version as number]!(r);
  const lanes = r.lanes as Partial<Lanes> | null;
  if (r.program !== program || r.cluster !== cluster || lanes === null || typeof lanes !== "object") return null;
  if (!Number.isInteger(r.day) || !num(r.used) || !num(r.writtenAtMs) || !num(r.bootAtMs) || !num(r.shortLives)) return null;
  const opt = (v: unknown) => (num(v) ? v : null);
  // A file that parses but holds a value out of reason is as lost as a corrupt one (the second review's M2 and L6): a negative or huge `r`, a negative
  // or huge count, lanes that do not add up to `used`.
  const lanesOf = LANES.map((l) => (num(lanes[l]) ? lanes[l] : 0));
  const sum = lanesOf.reduce((a, b) => a + b, 0);
  if (r.r !== null && r.r !== undefined && (!num(r.r) || r.r < 0 || r.r > P.R_MAX)) return null;
  if (r.used < 0 || r.used > P.FILE_MAX_CALLS || lanesOf.some((n) => n < 0 || n > P.FILE_MAX_CALLS)) return null;
  if (Math.abs(sum - r.used) > 1e-6 * Math.max(1, r.used)) return null;
  return {
    version: FILE_VERSION,
    program,
    cluster,
    day: r.day as number,
    used: r.used,
    lanes: Object.fromEntries(LANES.map((l, i) => [l, lanesOf[i]])) as Lanes,
    r: opt(r.r),
    rAtMs: opt(r.rAtMs),
    skewAtRollMs: opt(r.skewAtRollMs),
    writtenAtMs: r.writtenAtMs,
    bootAtMs: r.bootAtMs,
    shortLives: Math.max(0, Math.trunc(r.shortLives)),
    cleanStop: r.cleanStop === true,
  };
}

export type BootRead =
  | { state: "lost"; why: string }
  | { state: "whole" | "stale"; data: DayFileData; pad: number; shortLives: number };

/** What the boot makes of the file: its pad, its short lives, and whether it is whole, stale or lost. Pure. */
export function readBoot(text: string | null, o: { program: string; cluster: string; nowMs: number }): BootRead {
  if (text === null) return { state: "lost", why: "missing" };
  const data = parseDayFile(text, o.program, o.cluster);
  if (!data) return { state: "lost", why: "unreadable" };
  const gapSecs = Math.max(0, o.nowMs - data.writtenAtMs) / 1_000;
  const pad = P.RESTART_PAD + (data.cleanStop ? 0 : Math.ceil(Math.max(data.r ?? 0, P.R_BOOT) * gapSecs));
  const crash = !data.cleanStop && data.writtenAtMs - data.bootAtMs < P.SHORT_LIFE_SECS * 1_000;
  const shortLives = data.shortLives + (crash ? 1 : 0);
  const today = dayOf(o.nowMs) === data.day;
  const stale = today && !data.cleanStop && gapSecs > P.STALE_SECS;
  return { state: stale ? "stale" : "whole", data, pad, shortLives };
}

export function createDayFile(o: { path: string; program: string; cluster: string; nowMs: () => number; day: CallDay; io?: FileIo }) {
  const io = o.io ?? nodeIo;
  let [bootAtMs, shortLives, lastWriteMs, sinceWrite] = [o.nowMs(), 0, 0, 0];
  const write = (cleanStop: boolean): boolean => {
    const now = o.nowMs();
    const data: DayFileData = { ...o.day.snapshot(), version: FILE_VERSION, program: o.program, cluster: o.cluster, writtenAtMs: now, bootAtMs, shortLives, cleanStop };
    [lastWriteMs, sinceWrite] = [now, 0]; // a failed write is tried again at the next interval, not at every call
    try {
      io.write(o.path, JSON.stringify(data));
      return true;
    } catch {
      o.day.word("state_unwritable");
      return false;
    }
  };
  return {
    /** The boot: restores the day (or says it is lost or stale), counts the life, and writes BEFORE the first RPC call. */
    boot() {
      bootAtMs = o.nowMs();
      let read: BootRead;
      try {
        read = readBoot(io.read(o.path), { program: o.program, cluster: o.cluster, nowMs: bootAtMs });
      } catch {
        read = { state: "lost", why: "unreadable" };
      }
      if (read.state === "lost") {
        o.day.word("state_lost");
        o.day.fresh();
      } else {
        o.day.restore(read.data, read.pad);
        shortLives = read.shortLives;
        if (read.state === "stale") o.day.word("state_stale");
        if (shortLives > P.SAFE_BOOTS) o.day.word("boots");
      }
      write(false);
      return read.state;
    },
    /** Called after every counted call: writes every `DAY_WRITE_CALLS` calls. */
    noteCall() {
      if (++sinceWrite >= P.DAY_WRITE_CALLS) write(false);
    },
    /** The minute's timer: writes when `DAY_WRITE_SECS` have passed since the last write. */
    tick() {
      if (o.nowMs() - lastWriteMs >= P.DAY_WRITE_SECS * 1_000) write(false);
    },
    /** A roll moved the day: the new count is written at once. */
    rolled() {
      shortLives = 0; // the day's short lives start again at a roll (call-day.ts clears the words)
      write(false);
    },
    /** SIGTERM: the clean-stop mark. */
    stop: () => write(true),
  };
}

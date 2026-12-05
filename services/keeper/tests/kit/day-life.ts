/**
 * Purpose: the day file's tests' shared pieces (Sprint 54, lane qs, the keeper's day, stage 1): a file in memory that can be broken, and a keeper "life"
 *          (a call count with its day file) on an injected clock, so a test can boot, spend calls, stop or kill it and boot the next life.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, stage 1)
 */
import { createCallDay, type CallDay } from "../../src/call-day";
import { createDayFile, type DayFileData, type FileIo } from "../../src/day-file";
import { DAY_MS } from "../../src/day-props";

export const D = 20_000;
export const [PROGRAM, CLUSTER] = ["brot", "devnet"];
export const T0 = D * DAY_MS + 3 * 3_600_000; // 03:00 UTC

/** A file in memory; `broken` makes every write throw (a full disk, a read-only mount). */
export function memoryIo(first: string | null = null) {
  const io = { text: first, writes: 0, broken: false } as { text: string | null; writes: number; broken: boolean } & FileIo;
  io.read = () => io.text;
  io.write = (_path, text) => {
    if (io.broken) throw new Error("EROFS");
    io.text = text;
    io.writes++;
  };
  return io;
}
export function life(io: FileIo, clock: { ms: number }, o: { program?: string; cluster?: string } = {}) {
  const day: CallDay = createCallDay({ allowance: 13_600, nowMs: () => clock.ms, cycleMs: 15_000, batchMax: 10, onCount: () => file.noteCall() });
  const file = createDayFile({ path: "day.json", program: o.program ?? PROGRAM, cluster: o.cluster ?? CLUSTER, nowMs: () => clock.ms, day, io });
  return { day, file };
}
export const data = (io: { text: string | null }) => JSON.parse(io.text!) as DayFileData;
export const spend = (day: CallDay, n: number) => {
  for (let i = 0; i < n; i++) day.count("F", "getMultipleAccounts");
};


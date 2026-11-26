/**
 * Purpose: what the keeper knows of each race's scan (Sprint 51 fix round, lane qs; red team H1 to H3 and M3, diff audit M2,
 *          M3 and L5): the frontier (the last whole minute whose every wanted subject was READ, no touch found), the holes
 *          (minutes passed over unread: the service answered 404 for a minute too old to hold, kept as ranges to retry), what
 *          is stuck (a read that fails, with when it began) and what is pending (a touch found whose record the chain does not
 *          show yet), and the touch's own retry. The frontier and the holes are the only part worth keeping across a restart,
 *          so they alone are written to `KEEPER_RACE_STATE` (a small JSON file, one atomic write a run that changed it, as
 *          house-state.ts does; absent, the keeper keeps them in memory and a restart rescans a race from its opening,
 *          which is bounded: see race-duty.ts). A minute is never "scanned" by being skipped: a hole is unread, and counts.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

export const MINUTE_SECS = 60n;

export type Range = { from: bigint; to: bigint };

export type RaceScan = {
  /** The last whole minute read for every wanted subject; null before the first. */
  frontier: bigint | null;
  /** Minutes passed over unread, ascending and merged. */
  holes: Range[];
  /** A read that keeps failing: the minute, when (chain time) it began and why. */
  stuck: { minute: bigint; since: bigint; why: string } | null;
  /** A touch found and not yet shown on the chain: its minute, its subjects, when found. */
  pending: { minute: bigint; subjects: number[]; since: bigint } | null;
  /** A record the program refused because the book had closed: the subject's minute (a person must open the contest). */
  late: { subject: number; minute: bigint } | null;
  /** The touch's own retries: how many and when (ms) the next. */
  tries: { count: number; nextAt: number };
  /** The next time (chain seconds) a hole is probed again, or a race on curves reads its curves. */
  probeAt: bigint;
  /** A race on curves: the stamp time of each curve seen graduated, by subject (race-stamps.ts; not kept across a restart). */
  graduated: Map<number, bigint>;
};

export type RaceScans = Map<string, RaceScan>;

export const newScan = (): RaceScan => ({
  frontier: null,
  holes: [],
  stuck: null,
  pending: null,
  late: null,
  tries: { count: 0, nextAt: 0 },
  probeAt: 0n,
  graduated: new Map(),
});

export function scanOf(scans: RaceScans, cakeAt: string): RaceScan {
  let s = scans.get(cakeAt);
  if (!s) scans.set(cakeAt, (s = newScan()));
  return s;
}

/** Marks minute `m` (ascending) as passed over unread. */
export function addHole(scan: RaceScan, m: bigint) {
  const last = scan.holes[scan.holes.length - 1];
  if (last && last.to + MINUTE_SECS === m) last.to = m;
  else if (!last || last.to < m) scan.holes.push({ from: m, to: m });
}

/** The oldest hole's first minute was read after all: it is a hole no more. */
export function fillFirstHole(scan: RaceScan) {
  const first = scan.holes[0];
  if (!first) return;
  first.from += MINUTE_SECS;
  if (first.from > first.to) scan.holes.shift();
}

/** The holes at or before `limit`: how many minutes, and the first and last of them. */
export function unreadHoles(scan: RaceScan, limit: bigint) {
  let count = 0n;
  let [first, last]: (bigint | null)[] = [null, null];
  for (const h of scan.holes) {
    if (h.from > limit) break;
    const to = h.to < limit ? h.to : limit;
    count += (to - h.from) / MINUTE_SECS + 1n;
    first ??= h.from;
    last = to;
  }
  return { count: Number(count), first, last };
}

type Stored = { frontier: string | null; holes: [string, string][] };

/** Reads the state file (absent or unreadable: nothing known, never a throw). */
export function loadRaceState(path: string, log: (event: string, f: Record<string, unknown>) => void): RaceScans {
  const out: RaceScans = new Map();
  if (!existsSync(path)) return out;
  try {
    const stored = JSON.parse(readFileSync(path, "utf8")) as { scans?: Record<string, Stored> };
    for (const [at, s] of Object.entries(stored.scans ?? {})) {
      const scan = newScan();
      scan.frontier = s.frontier === null ? null : BigInt(s.frontier);
      scan.holes = s.holes.map(([a, b]) => ({ from: BigInt(a), to: BigInt(b) }));
      out.set(at, scan);
    }
  } catch (error) {
    log("race-state-unreadable", { detail: error instanceof Error ? error.message : String(error) });
  }
  return out;
}

/** Writes the frontiers and the holes, atomically (a temporary file renamed over it); a failure is logged, never thrown. */
export function saveRaceState(
  path: string,
  scans: RaceScans,
  log: (event: string, f: Record<string, unknown>) => void,
) {
  const stored: Record<string, Stored> = {};
  for (const [at, s] of scans)
    stored[at] = {
      frontier: s.frontier === null ? null : String(s.frontier),
      holes: s.holes.map((h) => [String(h.from), String(h.to)]),
    };
  try {
    writeFileSync(`${path}.tmp`, JSON.stringify({ version: 1, scans: stored }), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  } catch (error) {
    log("race-state-unwritable", { detail: error instanceof Error ? error.message : String(error) });
  }
}

/** The scans of Cakes no longer open are forgotten (a closed pot's frontier is of no use). */
export function pruneScans(scans: RaceScans, open: ReadonlySet<string>): boolean {
  let changed = false;
  for (const at of [...scans.keys()])
    if (!open.has(at)) {
      scans.delete(at);
      changed = true;
    }
  return changed;
}

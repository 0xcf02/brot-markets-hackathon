/**
 * Purpose: what the keeper knows of each race's scan (Sprint 51 fix round and delta round, lane qs; red team H1 to H3, M3, D3,
 *          D5; diff audit M2, M3 and L5): the frontier (the last whole minute whose every wanted subject was READ, no touch
 *          found), the holes (minutes passed over unread: the service answered 404 for a minute too old to hold, kept as ranges,
 *          each probed again on its own schedule), what is stuck (a read that fails, with when it began) and what is pending (a
 *          touch found whose record the chain does not show yet), and the touch's own retry. The frontier and the holes are the
 *          only part worth keeping across a restart, so they alone are written to `KEEPER_RACE_STATE` (a small JSON file, one
 *          atomic write a run that changed it, as house-state.ts does; absent, the keeper keeps them in memory and a restart
 *          rescans a race from its opening, which is bounded: see race-duty.ts). The file is a HINT to save requests, never a
 *          fact: it carries the program, the cluster and each scan's Cake creation, a file of another program or cluster, of an
 *          older format or that does not parse is ignored with a log line, and what is loaded is checked against the Cake before
 *          its first use (race-vet.ts). A minute is never "scanned" by being skipped: a hole is unread, and counts.
 *          Since Sprint 56 the file also keeps `late` (a record the program refused because the book had closed), and a scan with a `late` is
 *          kept, apart from the open races', until its pot is final (race-keep.ts), because the stage-1
 *          page offers that touch as the program's search proof (pot-reread-page.ts), which the page finds again from the chain after a
 *          restart (the proofs are not kept). A restart used to forget it. An older file, with no `late`, loads as none; a `late` that fits no
 *          subject of the Cake is dropped when used (race-vet.ts `lateFits`).
 * Version: 0.4.0 (Sprint 56's fix round: kept past the resolution; 0.3.0, Sprint 56: `late` kept; 0.2.0, the delta round; 0.1.0, the fix round)
 * Sprint:  51 (lane qs: the delta round); 56 (lane qc)
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

import { CAKE_MAX_SUBJECTS } from "@brot/sdk/tx";

export const MINUTE_SECS = 60n;

/** A range of unread minutes; `probeAt` (chain seconds, in memory only) is when it is asked for again. */
export type Range = { from: bigint; to: bigint; probeAt?: bigint };

export type RaceScan = {
  /** The last whole minute read for every wanted subject; null before the first. */
  frontier: bigint | null;
  /** Minutes passed over unread, ascending and merged. */
  holes: Range[];
  /** A number that grows with each new range of holes: the alerts' episode, so a filled hole never alerts again (race-alerts.ts). */
  holeEpisode: number;
  /** The Cake's creation the frontier and holes belong to (null: not known yet). */
  createdAt: bigint | null;
  /** Loaded from the file and not yet checked against the Cake (race-vet.ts). */
  unvetted: boolean;
  /** A read that keeps failing: the minute, when (chain time) it began and why. */
  stuck: { minute: bigint; since: bigint; why: string } | null;
  /** A touch found and not yet shown on the chain: its minute, its subjects, when found. */
  pending: { minute: bigint; subjects: number[]; since: bigint } | null;
  /** A record the program refused because the book had closed: the subject's minute (a person must open the contest). */
  late: { subject: number; minute: bigint } | null;
  /** The touch's own retries: how many and when (ms) the next. */
  tries: { count: number; nextAt: number };
  /** The next time (chain seconds) a race on curves reads its curves. */
  probeAt: bigint;
  /** A race on curves: the stamp time of each curve seen graduated, by subject (race-stamps.ts; not kept across a restart). */
  graduated: Map<number, bigint>;
  /** Sprint 52 (D8): the book's first recorded time (`infoAt`) as the keeper last saw it: a change reads the curves at once. */
  infoSeen: bigint;
  /** Sprint 52 (fix round, RT M6): since when (chain seconds) the request cap or a 429 pause has kept this race from reading; null when it reads. */
  deferred: { since: bigint } | null;
  /** Sprint 52 (fix round, RT L3): cycles in a row a subject's seen touch was not shown by the chain (it is acted on at the second). */
  gone: Map<number, number>;
  /** Sprint 52 (D11): the touch minute the chain last showed for each subject (race-rollback.ts); one that leaves sets the frontier back. */
  seen: Map<number, bigint>;
};

export type RaceScans = Map<string, RaceScan>;

export const newScan = (): RaceScan => ({
  ...{ frontier: null, holes: [], holeEpisode: 0, createdAt: null, unvetted: false },
  ...{ stuck: null, pending: null, late: null, tries: { count: 0, nextAt: 0 }, probeAt: 0n, graduated: new Map() },
  ...{ infoSeen: 0n, seen: new Map(), deferred: null, gone: new Map() },
});

export function scanOf(scans: RaceScans, cakeAt: string): RaceScan {
  let s = scans.get(cakeAt);
  if (!s) scans.set(cakeAt, (s = newScan()));
  return s;
}

/** Marks minute `m` (ascending) as passed over unread; a range that is not the last one's continuation is a new episode. */
export function addHole(scan: RaceScan, m: bigint) {
  const last = scan.holes[scan.holes.length - 1];
  if (last && last.to + MINUTE_SECS === m) last.to = m;
  else if (!last || last.to < m) {
    scan.holes.push({ from: m, to: m });
    scan.holeEpisode++;
  }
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

/** `late` (Sprint 56; decided [FD 2026-12-05, "Aceitar as três (Recomendado)"]): optional, so a file written before it loads as no late touch and the format version stays 2. */
type Stored = {
  frontier: string | null;
  holes: [string, string][];
  createdAt: string | null;
  late?: [number, string] | null;
};
/** What is kept across a restart, as one string: a run that changes it writes the file (race-duty.ts). */
export const keptOf = (s: RaceScan) =>
  JSON.stringify([
    ...[String(s.frontier), String(s.createdAt), s.holes.map((h) => [String(h.from), String(h.to)])],
    s.late ? [s.late.subject, String(s.late.minute)] : null,
  ]);
type Log = (event: string, f: Record<string, unknown>) => void;
/** Whose file it is: the program and the cluster the scans were made on. */
export type RaceStateMeta = { program: string; cluster: string };
const VERSION = 2;

/** A stored late touch (a subject and a minute), or null for none or anything that is not one: a hint is never a throw. */
function lateOf(stored: unknown): RaceScan["late"] {
  if (!Array.isArray(stored) || stored.length !== 2) return null;
  const [subject, minute] = stored as [unknown, unknown];
  if (
    !Number.isInteger(subject) ||
    (subject as number) < 0 ||
    (subject as number) >= CAKE_MAX_SUBJECTS ||
    typeof minute !== "string" ||
    !/^\d+$/.test(minute)
  )
    return null;
  return { subject: subject as number, minute: BigInt(minute) };
}

/** Reads the state file (absent, of another program or cluster, of an older format or unreadable: nothing known, never a throw). */
export function loadRaceState(path: string, log: Log, meta: RaceStateMeta): RaceScans {
  const out: RaceScans = new Map();
  if (!existsSync(path)) return out;
  try {
    const stored = JSON.parse(readFileSync(path, "utf8")) as Partial<RaceStateMeta> & {
      version?: number;
      scans?: Record<string, Stored>;
    };
    if (stored.version !== VERSION || stored.program !== meta.program || stored.cluster !== meta.cluster) {
      log("race-state-ignored", { why: "a file of another version, program or cluster" });
      return out;
    }
    for (const [at, s] of Object.entries(stored.scans ?? {})) {
      const scan = newScan();
      scan.frontier = s.frontier === null ? null : BigInt(s.frontier);
      scan.holes = s.holes.map(([a, b]) => ({ from: BigInt(a), to: BigInt(b) }));
      [scan.createdAt, scan.unvetted] = [s.createdAt === null ? null : BigInt(s.createdAt), true];
      scan.late = lateOf(s.late);
      out.set(at, scan);
    }
  } catch (error) {
    log("race-state-unreadable", { detail: error instanceof Error ? error.message : String(error) });
    out.clear();
  }
  return out;
}

/** Writes the frontiers and the holes, atomically (a temporary file renamed over it); a failure is logged, never thrown. */
export function saveRaceState(path: string, scans: RaceScans, log: Log, meta: RaceStateMeta) {
  const stored: Record<string, Stored> = {};
  for (const [at, s] of scans)
    stored[at] = {
      frontier: s.frontier === null ? null : String(s.frontier),
      holes: s.holes.map((h) => [String(h.from), String(h.to)]),
      createdAt: s.createdAt === null ? null : String(s.createdAt),
      late: s.late === null ? null : [s.late.subject, String(s.late.minute)],
    };
  try {
    writeFileSync(`${path}.tmp`, JSON.stringify({ version: VERSION, ...meta, scans: stored }), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  } catch (error) {
    log("race-state-unwritable", { detail: error instanceof Error ? error.message : String(error) });
  }
}

/** The scans of Cakes no longer open are forgotten, but a scan with a `late` stays while its pot is in `kept` (a closed pot's frontier is of no use). */
export function pruneScans(
  scans: RaceScans,
  open: ReadonlySet<string>,
  kept: ReadonlySet<string> = new Set(),
): boolean {
  let changed = false;
  for (const [at, scan] of [...scans])
    if (!open.has(at) && !(kept.has(at) && scan.late !== null)) {
      scans.delete(at);
      changed = true;
    }
  return changed;
}

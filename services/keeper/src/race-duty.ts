/**
 * Purpose: a race's touches (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 7.8; Sprint 51, lane qs; cake-duty.ts calls
 *          `touchTasks` once per open pot Cake, in its own pass after the other duties): the keeper proves the earliest touch in
 *          its minute and replaces a later one with an earlier proof while the book is open. It reads the whole minutes of the
 *          race in order from the opening, each with one request to Pyth's service for the first update at or after the minute
 *          (all the wanted feeds at once; a feed the answer lacks is asked for alone). THE FRONTIER PASSES A MINUTE ONLY WHEN
 *          EVERY WANTED SUBJECT WAS READ: a feed absent from the answer, a failing service or a young 404 keeps the minute; a
 *          minute the service no longer holds (404, ten minutes old or more) is a HOLE: counted, logged, alerted
 *          (race-alerts.ts), kept as a range and probed again hourly. It stops at the first minute with a touch, posts the
 *          proof of each hit (one blob's VAA a group) and records one subject a transaction (ties at the same minute all), and
 *          moves the frontier past that minute only when the chain's own Cake, read in a later cycle, shows the touch. A throw
 *          under the posting is a failed try of the touch, retried on a minute's scale (never past the book's close), and
 *          `touchTasks` never throws. Bounded: 30 minutes a Cake a run, 120 (four requests at a time) while more than 30 are
 *          behind, within the pass's time budget. The frontier and the holes survive a restart in `KEEPER_RACE_STATE`
 *          (race-state.ts); without it a restart reads the race again from its opening (a 7-day race: about 85 runs).
 *          Nothing is read from the chain: the Cake the cycle read is the input.
 *          Delta round (red team D3 to D5): a loaded scan is checked against the Cake before its first use (race-vet.ts); a 404 is a
 *          verdict per feed (race-read.ts): every readable feed of a minute is read and its touch recorded, and only the feeds with no
 *          update make the minute a hole; every range of holes is probed on its own hourly schedule.
 *          Sprint 52: every request goes through the races' cap and 429 pause (race-cap.ts: a capped run stops quietly, nothing is
 *          stuck), and a touch the chain showed and no longer shows sets the frontier back first (race-rollback.ts, D11).
 * Version: 0.4.0 (Sprint 52; 0.3.0, the delta round; 0.2.0, the fix round; 0.1.0, the first pass)
 * Sprint:  51 (lane qs: the race, the fix round, the delta round); 52
 *
 * What the deployed keeper needs [Pyth's service]: a key that reads `/v2/updates/price/{T}` for every feed of the race, with
 * history as long as the longest race plus the book's hold (KEEPER_HERMES_API_KEY_FILE, kind 19's key); a minute it no longer
 * holds is a hole, alerted, and a person checks it against Pyth's public history before the book closes.
 */
import type { CakeTask } from "./cake-duty";
import { NOT_YET_SECS } from "./cake-moments";
import { feedHex } from "./cake-rules";
import { HermesRefused } from "./pyth-hermes";
import { capped, RateCapped } from "./race-cap";
import { land } from "./race-land";
import { raceWarn, RACE_SETTLE_SECS, SCAN_MINUTES_PER_RUN } from "./race-alerts";
import { readMinute, type MinuteRead } from "./race-read";
import { checkTouches } from "./race-rollback";
import { decisiveMinute, isRace, MINUTE, minuteOf, priceSubjects, scanSpan, touchOf } from "./race-rules";
import { addHole, scanOf, type RaceScan } from "./race-state";
import { vetScan } from "./race-vet";

export { RACE_SETTLE_SECS, SCAN_MINUTES_PER_RUN };
/** Minutes a Cake reads in one run while more than a run's worth is behind, four requests at a time [PROP]. */
export const CATCH_UP_MINUTES_PER_RUN = 120;
export const CATCH_UP_PARALLEL = 4;
/** A hole is probed again this often, and at most this many of its minutes at a time [PROP]. */
export const HOLE_PROBE_SECS = 3_600n;
export const HOLE_PROBES_PER_RUN = 20;

/** `capped`: the race scan's request cap or a pause after a 429 (race-cap.ts) refused the request: nothing failed, the run stops. */
type Outcome = { kind: "read"; read: MinuteRead } | { kind: "error"; why: string } | { kind: "capped" };
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const mark = (s: RaceScan) =>
  JSON.stringify([String(s.frontier), String(s.createdAt), s.holes.map((h) => [String(h.from), String(h.to)])]);

/** Reads the race's next minutes and records what it finds; returns how many touches landed. Never throws. */
export async function touchTasks(t: CakeTask, until = t.nowMs + (t.deps.budgetMs ?? 40_000)): Promise<number> {
  if (!isRace(t.cake)) return 0;
  const now = t.view.chain.unixTimestamp;
  const scan = scanOf(t.deps.memory.race, t.cakeAt);
  const was = mark(scan);
  let recorded = 0;
  try {
    vetScan(t, scan, now); // a scan loaded from the file is believed no further than the chain allows (race-vet.ts)
    checkTouches(t, scan); // Sprint 52 (D11): a touch seen and gone sets the frontier back before anything is read (race-rollback.ts)
    confirm(t, scan);
    recorded = await run(t, scan, now, until);
  } catch (error) {
    t.report.failed++;
    stick(scan, now, scan.frontier === null ? t.cake.content.opensAt : scan.frontier + MINUTE, text(error));
    t.deps.log("race-error", { campaign: t.campaign, detail: text(error) });
  }
  raceWarn(t, scan, now, "touch", t.landing.dryRun);
  if (mark(scan) !== was) t.deps.memory.persistRace?.();
  return recorded;
}

const stick = (scan: RaceScan, now: bigint, minute: bigint, why: string) =>
  void (scan.stuck = { minute, since: scan.stuck?.since ?? now, why });

/** A found touch the chain now shows (or an earlier one by another hand) is no longer pending. */
export function confirm({ cake, deps }: Pick<CakeTask, "cake" | "deps">, scan: RaceScan) {
  const p = scan.pending;
  if (!p) return;
  const shown = p.subjects.every((i) => (touchOf(cake, i)?.minute ?? p.minute + 1n) <= p.minute);
  if (!shown && !(cake.infoAt > 0n && cake.infoAt < p.minute)) return;
  scan.pending = null;
  scan.tries = { count: 0, nextAt: 0 };
  deps.memory.updates.delete(String(p.minute));
}

async function fetchMinute(t: CakeTask, subjects: number[], m: bigint): Promise<Outcome> {
  try {
    const hermes = capped(t.deps.price!.hermes, t.deps.memory.raceCap, t.deps.nowMs ?? Date.now);
    return { kind: "read", read: await readMinute(t.cake, subjects, hermes, m) };
  } catch (error) {
    if (error instanceof RateCapped) return { kind: "capped" };
    if (error instanceof HermesRefused && error.unfetchable)
      t.alert("cake_feed_unfetchable", `${t.cakeAt}:race`, { campaign: t.campaign, status: error.status });
    return { kind: "error", why: text(error) };
  }
}

async function run(t: CakeTask, scan: RaceScan, now: bigint, until: number): Promise<number> {
  const { cake, deps, cakeAt, campaign } = t;
  if (scanSpan(cake, now, RACE_SETTLE_SECS, null) === null) {
    scan.deferred = null; // the book is closed or a target is no price yet: nothing is held back
    return 0;
  }
  if (!deps.price) {
    stick(scan, now, scan.frontier === null ? cake.content.opensAt : scan.frontier + MINUTE, "no Pyth service key");
    t.alert("cake_feed_unfetchable", `${cakeAt}:race`, { campaign, why: "no Pyth service key" });
    return 0;
  }
  const all = priceSubjects(cake);
  const subjects = all.filter((i) => !deps.recordable || deps.recordable.has(feedHex(cake.subjects[i]!.feedId)));
  for (const i of all.filter((x) => !subjects.includes(x)))
    t.alert("race_scan_behind", `${cakeAt}:unscannable:${i}`, {
      campaign,
      stage: "unscannable",
      subject: i,
      runbook: "race-scan-behind",
    });
  if (subjects.length === 0) return 0;
  const clock = deps.nowMs ?? Date.now;
  // Each range of holes is probed on its own schedule, hourly: the service may hold the minute after all (a longer history).
  let probes = 0;
  for (const hole of scan.holes) {
    while (probes < HOLE_PROBES_PER_RUN && hole.from <= hole.to && now >= (hole.probeAt ?? 0n) && clock() < until) {
      if (hole.from > minuteOf(decisiveMinute(cake))) break;
      probes++;
      const out = await fetchMinute(t, subjects, hole.from);
      if (out.kind === "capped") {
        scan.deferred ??= { since: now }; // the cap's or a pause's: probed again next run, and marked (race-alerts.ts `rate_limited`)
        break;
      }
      if (out.kind !== "read" || (out.read.unread.length > 0 && out.read.hits.length === 0)) {
        hole.probeAt = now + HOLE_PROBE_SECS;
        break;
      }
      if (out.read.hits.length > 0) return land(t, scan, hole.from, out.read, now);
      hole.from += MINUTE;
    }
  }
  scan.holes = scan.holes.filter((h) => h.from <= h.to);
  let span = scanSpan(cake, now, RACE_SETTLE_SECS, scan.frontier);
  const behind = span === null ? 0 : Number((span.to - span.from) / MINUTE) + 1;
  const [cap, width] =
    behind > SCAN_MINUTES_PER_RUN ? [CATCH_UP_MINUTES_PER_RUN, CATCH_UP_PARALLEL] : [SCAN_MINUTES_PER_RUN, 1];
  let [scanned, gone] = [0, 0];
  try {
    while (span !== null && scanned < cap && clock() < until) {
      const chunk: bigint[] = [];
      for (let m = span.from; m <= span.to && chunk.length < Math.min(width, cap - scanned); m += MINUTE) chunk.push(m);
      const outs = await Promise.all(chunk.map((m) => fetchMinute(t, subjects, m)));
      for (const [n, out] of outs.entries()) {
        const m = chunk[n]!;
        if (out.kind === "capped") {
          scan.deferred ??= { since: now }; // the frontier stays, nothing is stuck, but the race is marked: the next run goes on
          return 0;
        }
        if (out.kind === "error") {
          stick(scan, now, m, out.why);
          deps.log("race-scan", { campaign, minute: Number(m), detail: out.why });
          return 0;
        }
        const { hits, unread, refused } = out.read;
        // Only 404s unread (the service holds no update for those feeds): a hole once the minute is old, a wait while young.
        const only404 = unread.length > 0 && unread.every((f) => refused.includes(f));
        const hole = only404 && now - m >= NOT_YET_SECS;
        if (hits.length > 0) {
          if (unread.length > 0 && !hole) stick(scan, now, m, "a feed was not read");
          if (hole) addHole(scan, m);
          return land(t, scan, m, out.read, now); // every readable feed's touch is recorded, whatever another feed answered
        }
        if (only404 && !hole) return 0; // a young 404 waits
        if (unread.length > 0 && !hole) {
          stick(scan, now, m, `no update read for ${unread.length} feed(s)`);
          deps.log("race-scan", { campaign, minute: Number(m), detail: "a wanted feed was not in the answer" });
          return 0;
        }
        if (hole) {
          addHole(scan, m);
          gone++;
        }
        [scan.frontier, scan.stuck, scanned] = [m, null, scanned + 1];
        scan.deferred = null;
      }
      span = scanSpan(cake, now, RACE_SETTLE_SECS, scan.frontier);
    }
  } finally {
    if (gone > 0) deps.log("race-unreadable", { campaign, minutes: gone, holes: scan.holes.length });
  }
  return 0;
}

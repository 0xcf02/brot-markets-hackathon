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
 * Version: 0.2.0 (the fix round; 0.1.0, the first pass)
 * Sprint:  51 (lane qs: the race)
 *
 * What the deployed keeper needs [Pyth's service]: a key that reads `/v2/updates/price/{T}` for every feed of the race, with
 * history as long as the longest race plus the book's hold (KEEPER_HERMES_API_KEY_FILE, kind 19's key); a minute it no longer
 * holds is a hole, alerted, and a person checks it against Pyth's public history before the book closes.
 */
import type { CakeTask } from "./cake-duty";
import { cakeTouchIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { NOT_YET_SECS } from "./cake-moments";
import { postProofs, proofKey } from "./cake-price";
import { feedHex } from "./cake-rules";
import { HermesRefused, type AccumulatorUpdate } from "./pyth-hermes";
import { raceWarn, RACE_SETTLE_SECS, SCAN_MINUTES_PER_RUN, TOUCH_URGENT_SECS } from "./race-alerts";
import { readMinute, type MinuteRead } from "./race-read";
import { decisiveMinute, isRace, MINUTE, minuteOf, priceSubjects, scanSpan, touchOf } from "./race-rules";
import { addHole, fillFirstHole, scanOf, type RaceScan } from "./race-state";

export { RACE_SETTLE_SECS, SCAN_MINUTES_PER_RUN };
/** Minutes a Cake reads in one run while more than a run's worth is behind, four requests at a time [PROP]. */
export const CATCH_UP_MINUTES_PER_RUN = 120;
export const CATCH_UP_PARALLEL = 4;
/** A hole is probed again this often, and at most this many of its minutes at a time [PROP]. */
export const HOLE_PROBE_SECS = 3_600n;
export const HOLE_PROBES_PER_RUN = 20;

type Outcome = { kind: "read"; read: MinuteRead } | { kind: "young" } | { kind: "gone" } | { kind: "error"; why: string };
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));
const mark = (s: RaceScan) => JSON.stringify([String(s.frontier), s.holes.map((h) => [String(h.from), String(h.to)])]);

/** Reads the race's next minutes and records what it finds; returns how many touches landed. Never throws. */
export async function touchTasks(t: CakeTask, until = t.nowMs + (t.deps.budgetMs ?? 40_000)): Promise<number> {
  if (!isRace(t.cake)) return 0;
  const now = t.view.chain.unixTimestamp;
  const scan = scanOf(t.deps.memory.race, t.cakeAt);
  const was = mark(scan);
  let recorded = 0;
  try {
    confirm(t, scan);
    recorded = await run(t, scan, now, until);
  } catch (error) {
    t.report.failed++;
    stick(scan, now, scan.frontier === null ? t.cake.content.opensAt : scan.frontier + MINUTE, text(error));
    t.deps.log("race-error", { campaign: t.campaign, detail: text(error) });
  }
  raceWarn(t, scan, now);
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

async function fetchMinute(t: CakeTask, subjects: number[], m: bigint, now: bigint): Promise<Outcome> {
  try {
    return { kind: "read", read: await readMinute(t.cake, subjects, t.deps.price!.hermes, m) };
  } catch (error) {
    if (error instanceof HermesRefused && error.status === 404)
      return now - m >= NOT_YET_SECS ? { kind: "gone" } : { kind: "young" };
    if (error instanceof HermesRefused && error.unfetchable)
      t.alert("cake_feed_unfetchable", `${t.cakeAt}:race`, { campaign: t.campaign, status: error.status });
    return { kind: "error", why: text(error) };
  }
}

async function run(t: CakeTask, scan: RaceScan, now: bigint, until: number): Promise<number> {
  const { cake, deps, cakeAt, campaign } = t;
  if (scanSpan(cake, now, RACE_SETTLE_SECS, null) === null) return 0; // the book is closed or a target is no price yet
  if (!deps.price) {
    stick(scan, now, scan.frontier === null ? cake.content.opensAt : scan.frontier + MINUTE, "no Pyth service key");
    t.alert("cake_feed_unfetchable", `${cakeAt}:race`, { campaign, why: "no Pyth service key" });
    return 0;
  }
  const all = priceSubjects(cake);
  const subjects = all.filter((i) => !deps.recordable || deps.recordable.has(feedHex(cake.subjects[i]!.feedId)));
  for (const i of all.filter((x) => !subjects.includes(x)))
    t.alert("race_scan_behind", `${cakeAt}:unscannable:${i}`, { campaign, stage: "unscannable", subject: i, runbook: "race-scan-behind" });
  if (subjects.length === 0) return 0;
  const clock = deps.nowMs ?? Date.now;
  // A hole is probed hourly: the service may hold the minute after all (a longer history, a restored key).
  for (let k = 0; k < HOLE_PROBES_PER_RUN && scan.holes.length > 0 && now >= scan.probeAt && clock() < until; k++) {
    const m = scan.holes[0]!.from;
    if (m > minuteOf(decisiveMinute(cake))) break;
    const out = await fetchMinute(t, subjects, m, now);
    if (out.kind !== "read" || (out.read.unread.length > 0 && out.read.hits.length === 0)) {
      scan.probeAt = now + HOLE_PROBE_SECS;
      break;
    }
    if (out.read.hits.length > 0) return land(t, scan, m, out.read, now);
    fillFirstHole(scan);
  }
  let span = scanSpan(cake, now, RACE_SETTLE_SECS, scan.frontier);
  const behind = span === null ? 0 : Number((span.to - span.from) / MINUTE) + 1;
  const [cap, width] =
    behind > SCAN_MINUTES_PER_RUN ? [CATCH_UP_MINUTES_PER_RUN, CATCH_UP_PARALLEL] : [SCAN_MINUTES_PER_RUN, 1];
  let [scanned, gone] = [0, 0];
  try {
    while (span !== null && scanned < cap && clock() < until) {
    const chunk: bigint[] = [];
    for (let m = span.from; m <= span.to && chunk.length < Math.min(width, cap - scanned); m += MINUTE) chunk.push(m);
    const outs = await Promise.all(chunk.map((m) => fetchMinute(t, subjects, m, now)));
    for (const [n, out] of outs.entries()) {
      const m = chunk[n]!;
      if (out.kind === "young") return 0;
      if (out.kind === "error") {
        stick(scan, now, m, out.why);
        deps.log("race-scan", { campaign, minute: Number(m), detail: out.why });
        return 0;
      }
      if (out.kind === "gone") {
        addHole(scan, m);
        [scan.frontier, scanned, gone] = [m, scanned + 1, gone + 1];
        continue;
      }
      if (out.read.hits.length > 0) {
        if (out.read.unread.length > 0) stick(scan, now, m, "a feed was not read");
        return land(t, scan, m, out.read, now);
      }
      if (out.read.unread.length > 0) {
        stick(scan, now, m, `no update read for ${out.read.unread.length} feed(s)`);
        deps.log("race-scan", { campaign, minute: Number(m), detail: "a wanted feed was not in the answer" });
        return 0;
      }
      [scan.frontier, scan.stuck, scanned] = [m, null, scanned + 1];
    }
    span = scanSpan(cake, now, RACE_SETTLE_SECS, scan.frontier);
    }
  } finally {
    if (gone > 0) deps.log("race-unreadable", { campaign, minutes: gone, holes: scan.holes.length });
  }
  return 0;
}

/** Posts the proofs of `read.hits` at minute `m` and records each touch; the frontier waits for the chain to show them. */
async function land(t: CakeTask, scan: RaceScan, m: bigint, read: MinuteRead, now: bigint): Promise<number> {
  const { deps, cakeAt, campaign } = t;
  const kept = scan.pending?.minute === m ? scan.pending.subjects : [];
  const subjects = [...new Set([...kept, ...read.hits.map((h) => h.subject)])];
  scan.pending = { minute: m, subjects, since: scan.pending?.since ?? now };
  if (t.nowMs < scan.tries.nextAt) return 0;
  const key = `touch:${cakeAt}:${m}`;
  const left = t.cake.bookClosesAt - now;
  const fail = (detail: string) => {
    const count = scan.tries.count + 1;
    const wait = left <= TOUCH_URGENT_SECS ? 0 : Math.min(300_000, 60_000 * 2 ** (count - 1));
    scan.tries = { count, nextAt: t.nowMs + wait };
    t.report.failed++;
    deps.log("race-touch", { campaign, minute: Number(m), tries: count, detail });
    return 0;
  };
  let dry = false;
  try {
    const groups = new Map<AccumulatorUpdate, string[]>();
    for (const h of read.hits) {
      const blob = read.byFeed.get(h.feed)!;
      groups.set(blob, [...new Set([...(groups.get(blob) ?? []), h.feed])]);
    }
    for (const [blob, feeds] of groups) {
      deps.memory.updates.set(String(m), blob); // the minute's update is kept: no second request to the service
      const posted = await (deps.postProofs ?? postProofs)({ ...deps.price!, landing: t.landing }, deps.memory, m, feeds);
      if (posted.failed) return fail(posted.failed);
      dry ||= posted.wouldSend;
    }
    let [landed, unresolved] = [0, 0];
    for (const h of dry ? [] : read.hits) {
      const proof = deps.memory.proofs.get(proofKey(h.feed, m));
      if (!proof) {
        unresolved++;
        continue;
      }
      const ix = await cakeTouchIx(cakeAt, campaign, h.subject, m, proof);
      const result = await landSteps(t.landing, "cakeRecord", `${key}:${h.subject}`, [[ix]]);
      if (result.ok === true) landed++;
      else if (result.ok === "wouldSend") dry = true;
      else if (result.refusal === "RecordOutOfWindow") scan.late = { subject: h.subject, minute: m }; // the book closed first
      else if (!["RecordAlreadyMade", "TouchNotEarlier"].includes(result.refusal ?? "")) unresolved++;
    }
    if (dry) {
      scan.pending = null; // a dry run (a standby, KEEPER_DRY) is not a failed try and never pages
      deps.log("race-touch", { campaign, minute: Number(m), detail: "a dry run: nothing sent" });
    }
    if (unresolved > 0) return fail(`${unresolved} touch(es) not recorded`);
    scan.tries = { count: 0, nextAt: 0 };
    return landed;
  } catch (error) {
    return fail(text(error)); // an RPC 429 under the posting is a try of the touch, not the Cake's 30-minute back-off
  }
}

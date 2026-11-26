/**
 * Purpose: a race's touches (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 6.8 and 7.8; Sprint 51, lane qs; cake-duty.ts
 *          calls `touchTasks` once per open pot Cake): the keeper proves the earliest touch in its minute and replaces a
 *          later one with an earlier proof while the book is open. It scans the whole minutes of the race in order, from
 *          the opening, each with ONE request to Pyth's service for the first update at or after the minute (all the race's
 *          feeds at once), and keeps a frontier (cake-memory.ts) so a minute is asked for once; a restart forgets the frontier
 *          and scans again from the opening, which is how a touch the book lacked, or a later one, is found and replaced. A
 *          subject is looked at for a minute only if the Cake holds no touch of its own at or before it; the scan stops at the
 *          first minute that has a touch (a proof of a later minute is `TouchNotEarlier`, which the keeper never provokes:
 *          race-rules.ts bounds the span by the decisive minute) and goes on from there only on the chain's own word. A touch
 *          is posted (the proof's VAA and account, cake-price.ts's `postProofs`, sharing the minute's update already fetched)
 *          and recorded one subject a transaction, ties at the same minute all. Bounded: `SCAN_MINUTES_PER_RUN` minutes a Cake
 *          a run (the cycle is a minute, so a day of catching up is a few runs), the run's time budget, each Cake in its own
 *          try with the back-off of cake-memory.ts. Nothing is read from the chain: the Cake the cycle read is the input.
 *          Alerts (`race_scan_behind`, once each): the scan more than half an hour behind with no touch known, and the book
 *          closing within half its hold (3 hours at most) with the scan incomplete or a found touch unrecorded.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the race)
 *
 * What the deployed keeper needs [Pyth's service]: a key that reads `/v2/updates/price/{T}` for the race's feeds for every
 * minute since the opening (the same key as kind 19's price records, KEEPER_HERMES_API_KEY_FILE); a minute the service no
 * longer holds is skipped (nobody can prove it) and counted in the log.
 */
import type { CakeTask } from "./cake-duty";
import { cakeTouchIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { NOT_YET_SECS } from "./cake-moments";
import { postProofs, proofKey } from "./cake-price";
import { feedHex } from "./cake-rules";
import { firstAt, HermesRefused, type AccumulatorUpdate } from "./pyth-hermes";
import {
  decisiveMinute,
  isRace,
  MINUTE,
  minuteOf,
  minutesBehind,
  priceSubjects,
  reached,
  scanSpan,
  TOUCH_FRESH_SECS,
  wantsMinute,
} from "./race-rules";

/** Seconds after a minute before its first update is asked for (kind 19's moments wait the same). */
export const RACE_SETTLE_SECS = 5n;
/** Minutes asked for, per Cake, in one run [PROP]. */
export const SCAN_MINUTES_PER_RUN = 30;
/** The scan is alerted as lagging past this many minutes behind [PROP]. */
export const LAG_ALERT_MINUTES = 30;
/** The closing alert fires with at most this share of the hold left, and never more than three hours [PROP]. */
export const CLOSING_LEAD_MAX_SECS = 3 * 3_600;

type Hit = { subject: number; feed: string };

const frontierKey = (cakeAt: string) => `race:${cakeAt}`;

/** The subjects of `cake` that reach their target in `update`, a proof of the first update at or after `m` within a minute. */
export function hitsOf(
  cake: CakeTask["cake"],
  subjects: readonly number[],
  update: AccumulatorUpdate,
  m: bigint,
): Hit[] {
  const out: Hit[] = [];
  for (const i of subjects) {
    if (!wantsMinute(cake, i, m)) continue;
    const feed = feedHex(cake.subjects[i]!.feedId);
    const u = update.updates.find((x) => feedHex(x.parsed.feedId) === feed);
    if (!u || !firstAt(u.parsed, m) || u.parsed.publishTime - m > TOUCH_FRESH_SECS) continue;
    if (u.parsed.exponent !== cake.records[i]!.exponent || !reached(cake, i, u.parsed.price)) continue;
    out.push({ subject: i, feed });
  }
  return out;
}

/** Scans the race's next minutes and records what it finds; returns how many touches landed. */
export async function touchTasks(t: CakeTask): Promise<number> {
  const { cake, deps, cakeAt, campaign } = t;
  if (!isRace(cake)) return 0;
  const now = t.view.chain.unixTimestamp;
  const fkey = frontierKey(cakeAt);
  const done = deps.memory.frontier.get(fkey) ?? null;
  warn(t, now, done);
  const span = scanSpan(cake, now, RACE_SETTLE_SECS, done);
  if (span === null) return 0;
  if (!deps.price) {
    t.alert("cake_feed_unfetchable", `${cakeAt}:race`, { campaign, why: "no Pyth service key" });
    return 0;
  }
  const subjects = priceSubjects(cake).filter(
    (i) => !deps.recordable || deps.recordable.has(feedHex(cake.subjects[i]!.feedId)),
  );
  if (subjects.length === 0) return 0;
  const clock = deps.nowMs ?? Date.now;
  let [recorded, scanned] = [0, 0];
  for (let m = span.from; m <= span.to && scanned < SCAN_MINUTES_PER_RUN; m += MINUTE) {
    if (clock() - t.nowMs > (deps.budgetMs ?? 40_000)) break;
    const wanted = subjects.filter((i) => wantsMinute(cake, i, m));
    const feeds = [...new Set(wanted.map((i) => feedHex(cake.subjects[i]!.feedId)))];
    let hits: Hit[] = [];
    let update: AccumulatorUpdate | null = null;
    if (feeds.length > 0) {
      try {
        update = await deps.price.hermes.updateAt(feeds, m);
        hits = hitsOf(cake, subjects, update, m);
      } catch (error) {
        // A 404 for a young minute is "not yet"; for an old one the service holds no update and nobody can prove it.
        if (error instanceof HermesRefused && error.status === 404 && now - m >= NOT_YET_SECS) update = null;
        else {
          if (error instanceof HermesRefused && error.unfetchable)
            t.alert("cake_feed_unfetchable", `${cakeAt}:race`, { campaign, status: error.status });
          deps.log("race-scan", {
            campaign,
            minute: Number(m),
            detail: error instanceof Error ? error.message : String(error),
          });
          break;
        }
      }
    }
    if (hits.length === 0) {
      deps.memory.frontier.set(fkey, m);
      scanned++;
      continue;
    }
    recorded += await land(t, m, hits, update!);
    break; // a proof of a later minute is refused: the scan ends at the first minute with a touch
  }
  return recorded;
}

/** Posts the proofs of `hits` at minute `m` and records each touch; the frontier moves past the race once all are in. */
async function land(t: CakeTask, m: bigint, hits: Hit[], update: AccumulatorUpdate): Promise<number> {
  const { deps, cakeAt, campaign } = t;
  const key = `touch:${cakeAt}:${m}`;
  if (!deps.memory.mayTry(key, t.nowMs)) return 0;
  const fail = (detail: string) => {
    t.report.failed++;
    const spent = deps.memory.failed(key, t.nowMs);
    deps.log("race-touch", { campaign, minute: Number(m), tries: deps.memory.tries(key), detail });
    if (spent || deps.memory.tries(key) >= 3)
      t.alert("race_scan_behind", `${cakeAt}:touch`, { campaign, stage: "touch_unrecorded", minute: Number(m) });
    return 0;
  };
  deps.memory.updates.set(String(m), update); // the minute's update is kept: no second request to the service
  const posted = await (deps.postProofs ?? postProofs)({ ...deps.price!, landing: t.landing }, deps.memory, m, [
    ...new Set(hits.map((h) => h.feed)),
  ]);
  if (posted.failed || posted.wouldSend) return fail(posted.failed ?? "a dry run");
  let [landed, unresolved] = [0, 0];
  for (const h of hits) {
    const proof = deps.memory.proofs.get(proofKey(h.feed, m));
    if (!proof) {
      unresolved++;
      continue;
    }
    const ix = await cakeTouchIx(cakeAt, campaign, h.subject, m, proof);
    const result = await landSteps(t.landing, "cakeRecord", `${key}:${h.subject}`, [[ix]]);
    if (result.ok === true) landed++;
    // Someone recorded this subject or an earlier minute first: fine, the chain's word is read again next cycle.
    else if (result.ok === false && ["RecordAlreadyMade", "TouchNotEarlier"].includes(result.refusal ?? "")) continue;
    else unresolved++;
  }
  if (unresolved > 0) return fail(`${unresolved} touch(es) not recorded`);
  deps.memory.done(key);
  // Past the race: nothing later can be recorded, so the frontier goes to the last minute the book can take.
  deps.memory.frontier.set(frontierKey(cakeAt), minuteOf(decisiveMinute(t.cake)));
  return landed;
}

/** The two alerts: a scan that lags, and a book that closes on an incomplete scan. */
function warn(t: CakeTask, now: bigint, done: bigint | null) {
  const { cake, cakeAt, campaign } = t;
  const behind = minutesBehind(cake, now, RACE_SETTLE_SECS, done);
  if (behind > LAG_ALERT_MINUTES && cake.infoAt === 0n)
    t.alert("race_scan_behind", `${cakeAt}:lag`, { campaign, stage: "lagging", minutes: behind });
  const lead = BigInt(Math.min(CLOSING_LEAD_MAX_SECS, Math.floor(cake.bookHoldSecs / 2)));
  // More than a run's work still pending as the book nears its close: a scan that may not finish before it.
  if (behind > SCAN_MINUTES_PER_RUN && cake.bookClosesAt - now < lead)
    t.alert("race_scan_behind", `${cakeAt}:closing`, { campaign, stage: "closing", minutes: behind });
}

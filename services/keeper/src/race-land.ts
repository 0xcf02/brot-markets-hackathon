/**
 * Purpose: a race's found touch gets into the book (Sprint 51, lane qs; split from race-duty.ts in the fix round): the proof of
 *          each hit posted (one blob's VAA a group, cake-price.ts's `postProofs`, the minute's update already fetched) and one
 *          `cake_record` of `what` 3 a subject (ties at the same minute all). The touch's own retries, on a minute's scale and
 *          never past the book's close; a throw under the posting is a failed try (an RPC 429), a dry run is none, a record
 *          the program refused because the book closed is kept (`scan.late`) for the alert, and the frontier never moves here:
 *          it waits for the chain's own Cake to show the touch (race-duty.ts `confirm`).
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the fix round)
 */
import type { CakeTask } from "./cake-duty";
import { cakeTouchIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { postProofs, proofKey } from "./cake-price";
import type { AccumulatorUpdate } from "./pyth-hermes";
import { TOUCH_URGENT_SECS } from "./race-alerts";
import type { MinuteRead } from "./race-read";
import type { RaceScan } from "./race-state";

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Posts the proofs of `read.hits` at minute `m` and records each touch; the frontier waits for the chain to show them. */
export async function land(t: CakeTask, scan: RaceScan, m: bigint, read: MinuteRead, now: bigint): Promise<number> {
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
      const posted = await (deps.postProofs ?? postProofs)(
        { ...deps.price!, landing: t.landing },
        deps.memory,
        m,
        feeds,
      );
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
      else if (result.refusal === "RecordOutOfWindow")
        scan.late = { subject: h.subject, minute: m }; // the book closed first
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

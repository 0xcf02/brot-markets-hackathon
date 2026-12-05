/**
 * Purpose: a race on DBC curves (question 87) is stamped as each curve graduates (Sprint 51 fix round, lane qs; coordinator H1,
 *          diff audit H2): the program takes a race's stamp at any time while the book is open, the earliest stamp wins, and the
 *          first one recorded lowers the book's close to its own time plus the hold, so a keeper that stamps only from the deadline
 *          lets anyone's stamp of a LATER curve close the book before the earlier curve is stamped, and resolves the wrong winner
 *          itself. So, while the book is open and a curve is unstamped, the duty reads the curves in ONE batched read every ten
 *          minutes (144 a day for an open race on curves, nothing for any other pot or an idle cluster), and stamps the earliest
 *          curve that graduated at or before the deadline and at or before the book's first recorded stamp (a later one is
 *          refused by the book and never sent). A failed try is retried within the minute scale until the book's close (never
 *          backed off past it) and alerted like a touch (race-alerts.ts, `what` = "stamp"): at three tries, with ten minutes
 *          left, at every closing mark; a stamp the book refused because it closed is alerted at once.
 *          Sprint 52 (D8): a change of the book's first time (another wallet's stamp) reads the curves at once, not at the next poll.
 * Version: 0.3.0 (Sprint 52: the poll after a changed book; 0.2.0, the delta round: an unreadable curve is stuck, logged and alerted; 0.1.0)
 * Sprint:  51 (lane qs: the fix round, the delta round); 52
 */
import { curveGraduated, fetchRawMany, readCurvePool } from "@brot/sdk/read";
import type { Address } from "@solana/kit";

import type { CakeTask } from "./cake-duty";
import { cakeStampIx } from "./cake-ix";
import { landSteps } from "./cake-land";
import { bit, isStampSource, MEASURE } from "./cake-rules";
import { raceWarn, TOUCH_URGENT_SECS } from "./race-alerts";
import { confirm } from "./race-duty";
import { bookOpen } from "./race-rules";
import { scanOf } from "./race-state";

/** The curves are read this often while a race on curves has an unstamped one [PROP]. */
export const STAMP_POLL_SECS = 600n;

const unstamped = (t: CakeTask) =>
  Array.from({ length: Math.min(t.cake.subjectCount, t.cake.subjects.length) }, (_, i) => i).filter(
    (i) => isStampSource(t.cake.subjects[i]!.source) && Math.floor(t.cake.recorded / bit(i, MEASURE)) % 2 === 0,
  );

/** One run of a race on curves: the poll, the earliest eligible stamp, the alerts. Never throws. */
export async function raceStamps(t: CakeTask): Promise<number> {
  const { cake, deps, cakeAt, campaign, landing } = t;
  const now = t.view.chain.unixTimestamp;
  const scan = scanOf(deps.memory.race, cakeAt);
  confirm(t, scan); // a stamp the chain shows (or an earlier one by another hand) is no longer pending
  const todo = unstamped(t);
  if (todo.length === 0 || !bookOpen(cake, now)) return 0;
  let landed = 0;
  // D8 (Sprint 52): another hand's stamp moved the book's first time (and so its close): the curves are read at once, not at the
  // next poll, which a review window under ten minutes would not wait for. At most once per change, and a change is a first stamp.
  if (cake.infoAt !== scan.infoSeen) {
    if (cake.infoAt !== 0n) scan.probeAt = 0n;
    scan.infoSeen = cake.infoAt;
  }
  try {
    if (now >= scan.probeAt) {
      const held = await fetchRawMany(
        landing.rpc,
        todo.map((i) => cake.subjects[i]!.account),
      );
      let unreadable: string | null = null; // a curve the keeper cannot read is NOT a curve that has not graduated (red team D6)
      for (const [n, account] of held.entries()) {
        try {
          const pool = account ? readCurvePool(account.owner, account.data) : null;
          if (!pool) unreadable = `the curve of subject ${todo[n]} is missing or no pool the reader takes`;
          else if (curveGraduated(pool)) scan.graduated.set(todo[n]!, pool.finishCurveTimestamp);
        } catch (error) {
          unreadable = `the curve of subject ${todo[n]} is refused by the reader: ${error instanceof Error ? error.message : error}`;
        }
      }
      scan.probeAt = now + STAMP_POLL_SECS;
      scan.stuck = unreadable === null ? null : { minute: now, since: scan.stuck?.since ?? now, why: unreadable };
      if (unreadable !== null) deps.log("cake-stamp-curve", { campaign, detail: unreadable });
    }
    // Eligible: graduated at or before the deadline and the book's first stamp; the earliest of them (and its ties) goes.
    const ok = todo.filter((i) => {
      const ts = scan.graduated.get(i);
      return ts !== undefined && ts <= cake.content.deadlineAt && (cake.infoAt === 0n || ts <= cake.infoAt);
    });
    const first = ok.reduce<bigint | null>(
      (a, i) => (a === null || scan.graduated.get(i)! < a ? scan.graduated.get(i)! : a),
      null,
    );
    const send = ok.filter((i) => scan.graduated.get(i) === first);
    if (send.length > 0 && t.nowMs >= scan.tries.nextAt) {
      scan.pending ??= { minute: first!, subjects: send, since: now };
      const left = cake.bookClosesAt - now;
      for (const i of send) {
        const ix = await cakeStampIx(cakeAt, campaign, 2 ** i, [cake.subjects[i]!.account as Address]);
        const r = await landSteps(landing, "cakeRecord", `cake:${cakeAt}:stamp:${i}`, [[ix]]);
        if (r.ok === true) {
          landed++;
          scan.tries = { count: 0, nextAt: 0 };
          deps.memory.done(`stamprec:${cakeAt}:${i}`);
        } else if (r.ok === "wouldSend")
          scan.pending = null; // a dry run is no failed try
        else if (r.refusal === "RecordOutOfWindow") {
          scan.late = { subject: i, minute: first! };
          deps.memory.persistRace?.(); // a restart must not forget it (Sprint 56): this route is outside touchTasks' write
        } else {
          const count = scan.tries.count + 1;
          scan.tries = {
            count,
            nextAt: t.nowMs + (left <= TOUCH_URGENT_SECS ? 0 : Math.min(300_000, 60_000 * 2 ** (count - 1))),
          };
          t.report.failed++;
          deps.log("cake-stamp-record", { campaign, subject: i, tries: count, detail: r.detail });
        }
      }
    }
  } catch (error) {
    scan.stuck = {
      minute: now,
      since: scan.stuck?.since ?? now,
      why: error instanceof Error ? error.message : String(error),
    };
    deps.log("cake-stamp-record", { campaign, detail: scan.stuck.why });
  }
  raceWarn(t, scan, now, "stamp", landing.dryRun);
  return landed;
}

/**
 * Purpose: a touch the chain showed and then no longer shows (Sprint 52, lane qs; Sprint 51 delta round D11, a devnet rollback or reset:
 *          the keeper reads at `confirmed`): the scan stops at the first recorded touch and moves its frontier up to that minute, so if the
 *          touch leaves the Cake the scan would go on from the minute after it and the true minute would stay behind it, unread. Each
 *          cycle the keeper remembers, per subject, the touch minute the chain showed (`scan.seen`: its own touches, another wallet's,
 *          whoever recorded them); when a subject whose touch it saw shows none, or a LATER one (an earlier proof replaced by nothing
 *          earlier can only be a rollback: the program takes only an earlier minute), the frontier goes back to the minute before the
 *          touch, the memory of it is dropped and `race_scan_behind` says `touch_vanished` once (the key names the subject and the
 *          minute). An earlier touch than the one seen is the book's normal course and only updates the memory. The memory is not kept
 *          in `KEEPER_RACE_STATE`: a keeper that restarts across a rollback sees no touch it remembers (the file's frontier is vetted
 *          against the Cake by race-vet.ts, which discards a frontier at or past the deadline with nothing on the chain).
 *          A touch missing from ONE read is not acted on (a lagging node, red team L3): the second cycle in a row is.
 * Version: 0.2.0 (the fix round: two cycles in a row; 0.1.0)
 * Sprint:  52 (lane qs)
 */
import type { CakeTask } from "./cake-duty";
import { MINUTE, priceSubjects, touchOf } from "./race-rules";
import type { RaceScan } from "./race-state";

type Checked = Pick<CakeTask, "cake" | "cakeAt" | "campaign" | "alert" | "deps">;

/** Updates what the scan has seen of the touches and sets the frontier back for each that left; returns whether the frontier moved. */
export function checkTouches(t: Checked, scan: RaceScan): boolean {
  let moved = false;
  for (const i of priceSubjects(t.cake)) {
    const own = touchOf(t.cake, i)?.minute ?? null;
    const seen = scan.seen.get(i);
    if (seen === undefined || (own !== null && own < seen)) {
      if (own !== null) scan.seen.set(i, own);
      scan.gone.delete(i);
      continue;
    }
    if (own !== null && own <= seen) {
      scan.gone.delete(i); // the same touch
      continue;
    }
    // One read from a node that does not show it yet is a node behind (the pots' batch carries no minimum slot): the second cycle in a row acts.
    const missed = (scan.gone.get(i) ?? 0) + 1;
    scan.gone.set(i, missed);
    if (missed < 2) continue;
    scan.gone.delete(i);
    scan.seen.delete(i); // it left: nothing the scan passed after it can be trusted
    const before = seen - MINUTE;
    if (scan.frontier !== null && scan.frontier > before) {
      scan.frontier = before;
      moved = true;
    }
    t.deps.log("race-touch-vanished", { campaign: t.campaign, subject: i, minute: Number(seen) });
    t.alert("race_scan_behind", `${t.cakeAt}:vanished:${i}:${seen}`, {
      ...{ campaign: t.campaign, stage: "touch_vanished", subject: i, minute: Number(seen) },
      why: own === null ? "the chain no longer shows the touch" : "the chain shows a later touch than the one it showed",
      runbook: "race-scan-behind",
    });
  }
  return moved;
}

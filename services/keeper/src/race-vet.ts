/**
 * Purpose: a scan loaded from `KEEPER_RACE_STATE` is believed no further than the chain allows (Sprint 51 delta round, lane qs;
 *          red team D3): before its first use the frontier and the holes are checked against the Cake they claim to belong to.
 *          A scan made for another creation of the Cake's address (the file is older than its race) is dropped whole; a frontier
 *          before the race's first minute, or past the minute the clock and the book allow, is discarded and the race is read
 *          again; a frontier at or past the deadline with no touch recorded on the chain is discarded WITH AN ALERT (the case the
 *          file turns the keeper off in silence); the holes are cut to what the frontier covers. The file is a hint to save
 *          requests: a doubt is a rescan. Every discard is logged with the reason, never a throw.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the delta round)
 */
import type { CakeTask } from "./cake-duty";
import { RACE_SETTLE_SECS } from "./race-alerts";
import { decisiveMinute, firstMinute, MINUTE, minuteOf } from "./race-rules";
import type { RaceScan } from "./race-state";

type Vetted = Pick<CakeTask, "cake" | "cakeAt" | "campaign" | "alert" | "deps">;

/** Checks a loaded scan once, against the Cake and the chain's `now`; returns whether it changed what is kept. */
export function vetScan(t: Vetted, scan: RaceScan, now: bigint): boolean {
  const { cake } = t;
  const made = cake.createdAt ?? 0n;
  if (!scan.unvetted) {
    const fresh = scan.createdAt === null;
    scan.createdAt ??= made;
    return fresh;
  }
  scan.unvetted = false;
  const discard = (why: string, alert = false) => {
    t.deps.log("race-state-discarded", { campaign: t.campaign, why, frontier: String(scan.frontier) });
    if (alert)
      t.alert("race_scan_behind", `${t.cakeAt}:state:${t.cake.bookClosesAt}`, {
        ...{ campaign: t.campaign, stage: "state_discarded", why, runbook: "race-scan-behind" },
      });
    [scan.frontier, scan.holes] = [null, []];
  };
  if (scan.createdAt !== made) {
    discard("the file's scan is of another creation of this Cake");
    scan.late = null; // a refused record of another creation of the address is no fact of this one (Sprint 56)
  } else if (scan.frontier !== null) {
    const deadline = minuteOf(cake.content.deadlineAt);
    const high = [minuteOf(now - RACE_SETTLE_SECS), minuteOf(decisiveMinute(cake)), deadline].reduce((a, b) =>
      a < b ? a : b,
    );
    if (scan.frontier < firstMinute(cake)) discard("the frontier is before the race's first minute");
    else if (cake.infoAt === 0n && scan.frontier >= deadline)
      discard("the frontier is at or past the deadline with no touch on the chain", true);
    else if (scan.frontier > high) discard("the frontier is past what the clock and the book allow");
  }
  const [low, top] = [firstMinute(cake), scan.frontier];
  scan.holes = scan.holes
    .map((h) => ({ from: h.from < low ? low : h.from, to: top !== null && h.to > top ? top : h.to }))
    .filter((h) => top !== null && h.from <= h.to && h.from % MINUTE === 0n);
  return true;
}

/**
 * Purpose: F9's Clock crossing, recorded in its slot (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.9; Sprint 51, lane qs):
 *          the pot's Cake on the Clock asks for the first slot at or past N (or the start of epoch N), and a read more than 150
 *          slots late whose widened interval touches a period boundary voids the question (a house failure that returns
 *          everything), so the record is aimed, not left to the run's minute. It is kind 9's timing duty (clock-duty.ts, Sprint
 *          46's, tested there) run on a stand-in for the campaign: those timers read a target, a deadline and a kind only
 *          (crossing-rules.ts `crossingSubject`), so one planned each run arms every F9 pot whose moment is within five minutes,
 *          reads the Clock once for all that are due, and sends `cake_record` `what` 4 (no account) in the first slot at or past
 *          N, retrying while the window lasts. A crossing the program says is not reached is `notYet`, one it refuses for good
 *          (already recorded, out of its window) is `refused` and not retried. A pot whose window lapsed with its target
 *          reached and no record is alerted once (`crossing_missed`): the keeper failed, and the question will void as a house
 *          failure. Nothing is read from the chain by the plan: the view of the cycle is the input. The same duty resolves a
 *          question whose target the cluster has not reached by the deadline, in the deadline's own second (the duty's moment
 *          is the deadline, for it is then, not the run's minute, that "not by the deadline" can still be said alone).
 * Version: 0.2.0 (the deadline's resolution; 0.1.0)
 * Sprint:  51 (lane qs: F9)
 */
import type { Address } from "@solana/kit";
import type { ChainTime } from "@brot/sdk/read";

import type { Alerter } from "./alert";
import type { OpenCampaign } from "./campaigns";
import { cakeCrossingIx, potResolutionIxs } from "./cake-ix";
import { landSteps } from "./cake-land";
import type { ChainView } from "./chain";
import { createClockDuties, DUTY_HORIZON_MS, type ClockDuties, type DutyDeps } from "./clock-duty";
import { crossingOf, crossingState, crossingSubject } from "./crossing-rules";
import type { LandingContext } from "./landing";
import type { AttemptResult } from "./resolve";

export type CrossingDeps = Pick<
  DutyDeps,
  "readClock" | "pace" | "now" | "setTimer" | "clearTimer" | "active" | "alert"
> & {
  alerter: Pick<Alerter, "alert"> | null;
  log: (event: string, fields: Record<string, unknown>) => void;
};

export type Crossings = {
  /** Each run: arms the F9 pots of `view` whose moment is near, and alerts a window that lapsed unrecorded. */
  plan(view: ChainView, landing: LandingContext, readAtMs: number): Promise<number>;
  duties: ClockDuties;
  stop(): void;
};

/** A target reached and unrecorded for this long, with the armed duty not holding it, is alerted [PROP]: two cycles. */
export const UNRECORDED_ALERT_MS = 120_000;

export function createCrossings(deps: CrossingDeps): Crossings {
  const known = new Map<
    string,
    { cakeAt: Address; subject: number; kind: "slot" | "epoch"; n: bigint; deadline: bigint }
  >();
  let landing: LandingContext | null = null;
  const said = new Set<string>();
  const [dueSince, refused] = [new Map<string, number>(), new Set<string>()];

  /** `seen`: the tick's own read of the Clock, which this uses instead of a second one (a stale one is refused safely). */
  async function record(open: OpenCampaign, seen?: ChainTime): Promise<AttemptResult> {
    const at = known.get(open.address);
    const result = (attempt: AttemptResult["attempt"], detail: string | null = null): AttemptResult => ({
      ...{ attempt, campaign: open.address },
      detail,
    });
    if (!at || !landing) return result("failed", "no plan");
    // L1 and L4 (lane qp's reviews): the one Clock record belongs to its first caller, and once the cluster passes N after the
    // deadline "not by the deadline" can no longer resolve alone (reached and unrecorded is a missed window). So a target not
    // reached at the deadline is resolved at once, here, in the deadline's own second, not left to the run's minute.
    const chain = seen ?? (await deps.readClock());
    const reached = at.kind === "slot" ? chain.slot >= at.n : chain.epoch >= at.n;
    if (!reached && chain.unixTimestamp >= at.deadline) {
      const ixs = await potResolutionIxs(at.cakeAt, open.address);
      const done = await landSteps(landing, "cakeResolve", `crossing-none:${at.cakeAt}`, [ixs], "W");
      if (done.ok === true) return result("resolved");
      if (done.ok === "wouldSend") return result("wouldResolve");
      if (done.refusal === "NotResolvableYet") return result("notYet");
      return done.refusal === null ? result("failed", done.detail) : result("refused", done.refusal);
    }
    const ix = await cakeCrossingIx(at.cakeAt, open.address, at.subject);
    const landed = await landSteps(landing, "cakeRecord", `crossing:${at.cakeAt}`, [[ix]], "W") // the crossing rides W whatever its kind says (Sprint 54 fix round);
    if (landed.ok === true) return result("resolved");
    if (landed.ok === "wouldSend") return result("wouldResolve");
    if (landed.refusal === "ClockNotCrossed") return result("notYet");
    // Recorded already, or out of its window: the program's word, not a failure to retry.
    return landed.refusal === null ? result("failed", landed.detail) : result("refused", landed.refusal);
  }

  const duties = createClockDuties({
    ...{ resolve: record, readClock: deps.readClock, pace: deps.pace, horizonMs: DUTY_HORIZON_MS, maxReads: 120 },
    ...(deps.active ? { active: deps.active } : {}),
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.setTimer ? { setTimer: deps.setTimer } : {}),
    ...(deps.clearTimer ? { clearTimer: deps.clearTimer } : {}),
    ...(deps.alert ? { alert: deps.alert } : {}),
    log: deps.log,
  });

  return {
    duties,
    stop: () => duties.stop(),
    async plan(view, run, readAtMs) {
      landing = run;
      const [open, due, seen] = [[] as OpenCampaign[], [] as OpenCampaign[], new Set<string>()];
      for (const at of view.pots ?? []) {
        const cake = at.cake;
        if (cake === null) continue;
        const state = crossingState(cake, view.chain);
        if (state === "none" || state === "done") continue;
        seen.add(at.address);
        if (state === "lapsed") {
          missed(at.address, cake, view.chain);
          continue;
        }
        const subject = crossingSubject(cake);
        if (subject === null) continue;
        const c = crossingOf(cake)!;
        known.set(at.address, { cakeAt: at.cakeAt, ...c, deadline: cake.content.deadlineAt });
        open.push({ address: at.address, campaign: subject as never });
        if (state === "due") due.push(open[open.length - 1]!);
      }
      const armed = await duties.plan(open, view.chain, readAtMs);
      await fallback(due, run, readAtMs);
      for (const m of [known, dueSince, said, refused] as { keys(): Iterable<string>; delete(k: string): unknown }[])
        for (const k of [...m.keys()]) if (!seen.has(k)) m.delete(k); // a pot no longer open is forgotten (diff audit L8)
      return armed;
    },
  };

  /**
   * The crossing's own fallback (diff audit H1): a pot whose target is reached and whose record the armed duty does not hold
   * (never armed, its read budget spent, its retries over, a restart) is recorded from the run itself, every cycle, until the
   * program's window ends; unrecorded for two cycles it is alerted while there is still time. The standby's gate is honoured.
   */
  async function fallback(due: OpenCampaign[], run: LandingContext, readAtMs: number) {
    if (deps.active && !deps.active()) return;
    const held = new Set(duties.armed());
    for (const o of due) {
      if (held.has(o.address) || refused.has(o.address)) continue;
      const since = dueSince.get(o.address) ?? readAtMs;
      dueSince.set(o.address, since);
      const result = await record(o).catch((e: unknown): AttemptResult => ({
        attempt: "failed",
        campaign: o.address as never,
        detail: String(e),
      }));
      deps.log("crossing-fallback", { campaign: o.address, attempt: result.attempt, detail: result.detail ?? null });
      if (result.attempt === "refused") refused.add(o.address);
      const at = known.get(o.address)!;
      const ok = result.attempt === "resolved" || result.attempt === "wouldResolve" || result.attempt === "refused";
      if (!ok && !run.dryRun && readAtMs - since >= UNRECORDED_ALERT_MS)
        deps.alerter?.alert("crossing_missed", `${o.address}:due`, {
          ...{ pot: o.address, stage: "unrecorded", target: at.n.toString(), kind: at.kind },
          sinceSeconds: Math.floor((readAtMs - since) / 1_000),
        });
    }
  }

  /** The window lapsed with the target reached and no record: the keeper's failure, said once. */
  function missed(pot: Address, cake: NonNullable<ChainView["pots"]>[number]["cake"], chain: ChainTime) {
    const c = crossingOf(cake!);
    const reached = c !== null && (c.kind === "slot" ? chain.slot >= c.n : chain.epoch > c.n);
    if (!reached || said.has(pot)) return;
    said.add(pot);
    deps.alerter?.alert("crossing_missed", pot, { pot, target: c!.n.toString(), kind: c!.kind });
  }
}

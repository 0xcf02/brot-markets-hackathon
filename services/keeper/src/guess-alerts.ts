/**
 * Purpose: a typed guess's alerts (QUESTION-FORMATS-SPEC 1.0.5 section 6.7; Sprint 52, lane qs), from the pots the cycle already read: no
 *          read, no network, nothing on an idle cluster (no guess pot, no check), and apart from the pot duties (which a waiting pot is not
 *          walked by), so a stuck pot is heard of in HOURS, not at the 30-day backstop. `guess_pass`: `extra_pass` when a pot needs more
 *          than one pass (somebody claimed a wrong radius, or resolved first), said for ANY guess pot at pass 2 or later, confirmed or not
 *          (a recount that finishes inside one run is still heard of), ONCE a pot a day with the pass number it had then (a hostile claim is
 *          up to 20 passes, never up to 20 alerts); and `bound_reached` ONLY after the last pass the program allows has completed and
 *          failed (`floor(log2(distinct distances))` passes after the first, the program's own bound: the last allowed pass still running is no alarm).
 *          `claim_unread` and `claim_zero` are the resolution's (cake-resolve.ts); `daily_bound` is the pass work's (guess-budget.ts).
 *          `guess_unconfirmed`: a pot whose radius is still not confirmed 1 h, 6 h, 24 h and 7 d after its question became final, and 7 d,
 *          1 d and 1 h before the backstop (the ordinary 30 days after the question became final: the pot is then finalized as a Refund, everything
 *          back). Each alert is said once (the cycle's keys), and says the pot, the pass and the figures.
 * Version: 0.2.0 (the fix round: extra_pass for a confirmed pot too and once a day; bound_reached only when the last pass failed; 0.1.0)
 * Sprint:  52 (lane qs)
 */
import type { ChainTime } from "@brot/sdk/read";

import type { Alerter } from "./alert";
import type { CakeMemory } from "./cake-memory";
import type { ChainView } from "./chain";
import { callBudgetOf } from "./call-budget";
import { boundFigures, perDayOf } from "./guess-budget";
import { GUESS_CONFIRMED, GUESS_FAILED, gridPoints, guessActive, guessDone, guessLimitAt, passBound } from "./guess-plan";
import type { PotAt } from "./pot-chain";
import { finalMoment } from "./pot-plan";

/** Seconds after the question became final at which an unconfirmed radius is said [PROP]: 1 h, 6 h, 24 h, 7 d. */
export const FINAL_MARKS_SECS = [3_600n, 21_600n, 86_400n, 604_800n];
/** Seconds before the backstop at which it is said again [PROP]: 7 d, 1 d, 1 h. */
export const LEFT_MARKS_SECS = [604_800n, 86_400n, 3_600n];
const DAY_SECS = 86_400n;

type Deps = { memory: Pick<CakeMemory, "firstAlert">; alerter: Pick<Alerter, "alert"> | null };

/** Whether the last pass the program allows (`1 + bound`) has completed and failed, or the bound is passed. */
export const boundReached = (pass: number, state: number, bound: number): boolean =>
  pass - 1 > bound || (pass - 1 >= bound && state === GUESS_FAILED);

/** `extra_pass` for `at` (once a pot a day, with the pass it names): from the view's watch and from the recount's own landing (pot-round.ts). */
export function sayExtraPass(deps: Deps, at: PotAt, pass: number, now: bigint) {
  try {
    const [points, p] = [gridPoints(at.cake!), at.pot];
    const key = `${at.address}:extra:${now / DAY_SECS}`;
    if (!deps.memory.firstAlert(`guess_pass:${key}`)) return;
    const detail = { pot: at.address, pass, state: p.guessState, bound: passBound(at.cake!), points: Number(points) };
    deps.alerter?.alert("guess_pass", key, { ...detail, stage: "extra_pass", runbook: "guess-pass" });
  } catch {
    // an alert never stops a cycle
  }
}

/** `daily_bound`, once a pot a UTC day, with the figures (guess-budget.ts): said where the bound is first met and where a spent bound is found. */
export function sayDailyBound(deps: Deps, at: PotAt, chain: ChainTime, batch: number) {
  try {
    const day = chain.unixTimestamp / DAY_SECS;
    if (!deps.memory.firstAlert(`guess_pass:${at.address}:daily:${day}`)) return;
    const detail = boundFigures(at, chain.unixTimestamp, batch, finalMoment(at, chain), perDayOf(deps.memory));
    deps.alerter?.alert("guess_pass", `${at.address}:daily:${day}`, { ...detail, stage: "daily_bound", runbook: "guess-pass" });
  } catch {
    // an alert never stops a cycle
  }
}

/**
 * `calls_spent` (Sprint 53's fix round, decision D27): ONE alert a UTC day, the first time pot work is held because the day's call budget is spent
 * (call-budget.ts): what was used, the limit and when the hold ends. Nothing it holds is lost: the pots wait for the next UTC midnight.
 */
export function sayCallsSpent(deps: Deps, holder: object, nowMs: number) {
  try {
    const budget = callBudgetOf(holder);
    const day = Math.floor(nowMs / 86_400_000);
    if (!deps.memory.firstAlert(`guess_pass:calls:${day}`)) return;
    const detail = { used: budget.used(nowMs), limit: budget.limit, resumes_at: Math.floor(budget.resumeAtMs(nowMs) / 1_000) };
    deps.alerter?.alert("guess_pass", `calls:${day}`, { ...detail, stage: "calls_spent", runbook: "guess-pass" });
  } catch {
    // an alert never stops a cycle
  }
}

/** Every guess pot of the cycle's view, its alerts. Never throws. */
export function watchGuess(deps: Deps, view: Pick<ChainView, "pots" | "chain">) {
  const now = view.chain.unixTimestamp;
  for (const at of view.pots ?? []) {
    if (!guessActive(at) || at.cake === null) continue;
    try {
      const say = (kind: "guess_pass" | "guess_unconfirmed", key: string, detail: Record<string, string | number>) => {
        if (deps.memory.firstAlert(`${kind}:${key}`)) deps.alerter?.alert(kind, key, detail);
      };
      const [p, points] = [at.pot, gridPoints(at.cake)];
      const bound = passBound(at.cake);
      const base = { pot: at.address, pass: p.guess.pass, state: p.guessState, bound, points: Number(points) };
      // One a pot a day, with the pass it had then: a pass that confirms inside one run is heard of too (confirmed or not).
      if (p.guess.pass >= 2) sayExtraPass(deps, at, p.guess.pass, now);
      if (guessDone(at) && p.guessState !== GUESS_CONFIRMED) continue; // a pot nobody entered has nothing to count and nothing to lose
      if (p.guessState !== GUESS_CONFIRMED && boundReached(p.guess.pass, p.guessState, bound))
        say("guess_pass", `${at.address}:bound`, { ...base, stage: "bound_reached", runbook: "guess-pass" });
      const final = finalMoment(at, view.chain);
      const limit = final === null ? null : guessLimitAt(final); // no backstop is near while the question is not final
      const left = limit === null ? null : limit - now;
      const since = final === null ? null : now - final;
      const after = since === null ? undefined : [...FINAL_MARKS_SECS].reverse().find((m) => since >= m);
      const before = left === null ? undefined : [...LEFT_MARKS_SECS].reverse().find((m) => left <= m);
      const more = { ...base, backstopAt: limit === null ? 0 : Number(limit), runbook: "guess-unconfirmed" };
      // Sprint 53 (red team M1): a CONFIRMED pot whose `pot_finalize` has not landed keeps the backstop's marks: past the limit it is a refund.
      if (p.guessState === GUESS_CONFIRMED) {
        if (before !== undefined)
          say("guess_unconfirmed", `${at.address}:left:${before}`, { ...more, stage: "backstop_near", confirmed: 1 });
        continue;
      }
      if (after !== undefined) say("guess_unconfirmed", `${at.address}:final:${after}`, { ...more, stage: "after_final" });
      if (before !== undefined) say("guess_unconfirmed", `${at.address}:left:${before}`, { ...more, stage: "backstop_near" });
    } catch {
      continue; // an alert never stops a cycle
    }
  }
}

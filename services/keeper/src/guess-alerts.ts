/**
 * Purpose: a typed guess's alerts (QUESTION-FORMATS-SPEC 1.0.5 section 6.7; Sprint 52, lane qs), from the pots the cycle already read: no
 *          read, no network, nothing on an idle cluster (no guess pot, no check), and apart from the pot duties (which a waiting pot is not
 *          walked by), so a stuck pot is heard of in HOURS, not at the 30-day backstop. `guess_pass`: `extra_pass` when a pot needs more
 *          than one pass (somebody claimed a wrong radius, or resolved first), and `bound_reached` when it has used the program's bound
 *          (`ceil(log2(points))`) of passes after the claimed one without a confirmed radius; `claim_unread` is the resolution's
 *          (cake-resolve.ts). `guess_unconfirmed`: a pot whose radius is still not confirmed 1 h, 6 h, 24 h and 7 d after its question
 *          became final, and 7 d, 1 d and 1 h before the backstop (`GUESS_RADIUS_LIMIT_SECS` after `resolved_at`: the pot is then
 *          finalized as a Refund, everything back). Each alert is said once (the cycle's keys), and says the pot, the pass and the figures.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import type { Alerter } from "./alert";
import type { CakeMemory } from "./cake-memory";
import type { ChainView } from "./chain";
import { GUESS_CONFIRMED, gridPoints, guessActive, guessDone, guessLimitAt, passBound } from "./guess-plan";
import { finalMoment } from "./pot-plan";

/** Seconds after the question became final at which an unconfirmed radius is said [PROP]: 1 h, 6 h, 24 h, 7 d. */
export const FINAL_MARKS_SECS = [3_600n, 21_600n, 86_400n, 604_800n];
/** Seconds before the backstop at which it is said again [PROP]: 7 d, 1 d, 1 h. */
export const LEFT_MARKS_SECS = [604_800n, 86_400n, 3_600n];

type Deps = { memory: Pick<CakeMemory, "firstAlert">; alerter: Pick<Alerter, "alert"> | null };

/** Every guess pot of the cycle's view, its alerts. Never throws. */
export function watchGuess(deps: Deps, view: Pick<ChainView, "pots" | "chain">) {
  const now = view.chain.unixTimestamp;
  for (const at of view.pots ?? []) {
    if (!guessActive(at) || at.cake === null || guessDone(at)) continue;
    try {
      const say = (kind: "guess_pass" | "guess_unconfirmed", key: string, detail: Record<string, string | number>) => {
        if (deps.memory.firstAlert(`${kind}:${key}`)) deps.alerter?.alert(kind, key, detail);
      };
      const [p, points] = [at.pot, gridPoints(at.cake)];
      const bound = passBound(points);
      const base = { pot: at.address, pass: p.guess.pass, state: p.guessState, bound, points: Number(points) };
      if (p.guess.pass >= 2)
        say("guess_pass", `${at.address}:pass:${p.guess.pass}`, { ...base, stage: "extra_pass", runbook: "guess-pass" });
      if (p.guess.pass - 1 >= bound && p.guessState !== GUESS_CONFIRMED)
        say("guess_pass", `${at.address}:bound`, { ...base, stage: "bound_reached", runbook: "guess-pass" });
      const final = finalMoment(at, view.chain);
      const left = guessLimitAt(at) - now;
      const since = final === null ? null : now - final;
      const after = since === null ? undefined : [...FINAL_MARKS_SECS].reverse().find((m) => since >= m);
      const before = [...LEFT_MARKS_SECS].reverse().find((m) => left <= m);
      const more = { ...base, backstopAt: Number(guessLimitAt(at)), runbook: "guess-unconfirmed" };
      if (after !== undefined) say("guess_unconfirmed", `${at.address}:final:${after}`, { ...more, stage: "after_final" });
      if (before !== undefined) say("guess_unconfirmed", `${at.address}:left:${before}`, { ...more, stage: "backstop_near" });
    } catch {
      continue; // an alert never stops a cycle
    }
  }
}

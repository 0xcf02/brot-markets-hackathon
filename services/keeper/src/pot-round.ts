/**
 * Purpose: one pot's pass of the keeper's duties (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 5.1 and 7.2; Sprint 50, lane
 *          qs, split out of pot-duty.ts in the fix round): up to `ROUNDS` times, list the pot's entries when the plan
 *          needs them, plan (pot-plan.ts), keep out the steps in their back-off and, in a USDC pot, the steps held for a
 *          missing token account (pot-held.ts: they take no place in the round and are no progress), cut the round to
 *          `STEPS_PER_ROUND`, land it in chunks of one transaction's worth with the run's budget checked between chunks,
 *          and read the pot again while something moved it. A step that was only simulated by a standby (a dry run) is
 *          no try of the step: it has a key of its own, so a keeper that takes over starts with the real one clean. A
 *          money invariant the program refuses raises `settle_invariant` at once (settle-alert.ts); a step that spent its
 *          tries raises `pot_step_spent`. The pass says what it did: the steps it sent (attempted), whether one moved the
 *          pot (progress) and whether it listed the entries, so the run (pot-duty.ts) counts only a pot that sent a step
 *          to its bound, and makes a pot that listed and moved nothing wait (pot-state.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { Currency, decodeCake, decodePot, type ChainTime } from "@brot/sdk/read";

import type { Alerter } from "./alert";
import { withRetry } from "./backoff";
import { fetchMany } from "./chain";
import { onLane } from "./day-wire";
import { landItems, reservedOnly, type ItemResult, type LandingContext } from "./landing";
import { chunks, chunksFromEnd } from "./pot-chunks";
import { sayCallsSpent, sayDailyBound, sayExtraPass } from "./guess-alerts";
import { afterLanded, isPassStage, rideFinalize, ROUND_STEPS } from "./guess-plan";
import { bounded, heldByCalls, noteSends, sendsSpent } from "./guess-budget";
import { noteCarried, withRecountClaims } from "./guess-recount-claim";
import { listPotEntries, type PotAt, type PotEntryAt } from "./pot-chain";
import type { PotDutyDeps, PotReport } from "./pot-duty";
import { releaseHolds } from "./pot-held";
import { isRide, needsPotEntries, planPot, potStepKey, type PotStep } from "./pot-plan";
import { dryKey, remember, type PotState } from "./pot-state";
import { itemOf, landPotUsdc } from "./pot-usdc";
import { alertInvariants } from "./settle-alert";
import { createUsdcState } from "./usdc-state";

/** The bounds of one pot's pass [PROP]: re-plans of it, and steps in a round. */
export const ROUNDS = 6;
export const STEPS_PER_ROUND = ROUND_STEPS;

export type PotPass = { attempted: number; progress: boolean; listed: boolean };
export type PotRun = {
  deps: PotDutyDeps;
  landing: LandingContext;
  chain: ChainTime;
  report: PotReport;
  state: PotState;
  nowMs: number;
  inBudget: () => boolean;
  /** The cycle's context slot: the claim's reads are never an older node's (guess-recount-claim.ts). */
  minSlot?: bigint | null;
};

/** `at` as the chain holds it now; null once its account is closed. */
async function reread(landing: LandingContext, at: PotAt): Promise<PotAt | null> {
  const { accounts } = await withRetry(() => fetchMany(landing.rpc, [at.address, at.cakeAt]));
  const held = accounts.get(at.address) ?? null;
  if (held === null) return null;
  const cake = accounts.get(at.cakeAt) ?? null;
  let decoded = null;
  try {
    decoded = cake === null ? null : decodeCake(cake);
  } catch {
    decoded = null;
  }
  return { ...at, pot: decodePot(held), cake: decoded };
}

/** A chunk of the round's steps landed: a SOL pot through the plain landing, a USDC pot through its token tail. */
async function land(run: PotRun, at: PotAt, steps: readonly PotStep[]) {
  const { deps } = run;
  // Sprint 54: the finalization is a duty with a date: the simulations ride Q and the SEND rides D only if the transaction still holds a `pot_finalize` after its simulation (landing.ts `laneOf`)
  const landing: LandingContext = { ...onLane(run.landing, "Q"), laneOf: (live) => (live.some((i) => i.kind === "finalize") ? "D" : "Q") };
  if (at.pot.currency === Currency.Usdc) {
    const alert = (pot: string, detail: Record<string, string | number>) =>
      deps.alerter?.alert("payout_held", pot, detail);
    const usdc = deps.usdc ?? (deps.usdc = createUsdcState());
    return landPotUsdc({ landing, usdc, alert }, at.address, at.pot.mint, steps);
  }
  return { results: await landItems(landing, await Promise.all(steps.map((s) => itemOf(s, null)))), held: [] };
}

/** The transactions a chunk's results sent: each signature once; a dry run's simulated chunk counts as one (nothing is sent, nothing bounds it else). */
export const transactionsOf = (results: readonly ItemResult[]): number =>
  new Set(results.flatMap((r) => (r.signature === undefined ? [] : [r.signature]))).size +
  (results.some((r) => r.outcome === "wouldSend") ? 1 : 0);

/** `EscrowRentUnavailable` and `PotNotFinal`: the program's own waits, never a step the keeper keeps getting wrong. */
export const ESCROW_RENT_UNAVAILABLE = 6271;
export const POT_NOT_FINAL = 6352;

/** One result: a landed step is done, a refused or failed one backs off (alerted once its tries are spent). */
function record(run: PotRun, at: PotAt, r: ItemResult) {
  const { deps, report, nowMs, state } = run;
  report[r.outcome === "landed" ? "landed" : r.outcome]++;
  remember(state, at, [r.key, dryKey(r.key)]);
  if (r.outcome === "landed") return void deps.memory.done(r.key);
  if (r.outcome === "wouldSend") return void deps.memory.failed(dryKey(r.key), nowMs); // not a try of the step itself
  if (r.code === ESCROW_RENT_UNAVAILABLE || r.code === POT_NOT_FINAL) {
    // The fee vault lacks the SOL for an escrow's rent, or the question is not final yet: the step waits (a back-off), is
    // never a spent step, and the first alerts the team (`escrow_rent_low`, who tops the fee vault up).
    deps.memory.failed(r.key, nowMs);
    deps.log("pot-waiting", { pot: at.address, step: r.key, code: r.code });
    if (r.code === ESCROW_RENT_UNAVAILABLE) deps.alerter?.alert("escrow_rent_low", "fee_vault", { pot: at.address });
    return;
  }
  const spent = deps.memory.failed(r.key, nowMs);
  deps.log(`pot-${r.outcome}`, { pot: at.address, step: r.key, detail: r.detail, tries: deps.memory.tries(r.key) });
  if (spent) deps.alerter?.alert("pot_step_spent", at.address, { step: r.key, tries: deps.memory.tries(r.key) });
}

/** The steps of `planned` that may be tried now: not held, not in back-off (a dry run's included). */
const mayTry = (run: PotRun, held: ReadonlySet<string>) => (step: PotStep) => {
  const key = potStepKey(step);
  return !held.has(key) && run.deps.memory.mayTry(key, run.nowMs) && run.deps.memory.mayTry(dryKey(key), run.nowMs);
};

/** One pot's rounds: plan, land, read it again while something moved it. */
export async function potPass(run: PotRun, first: PotAt): Promise<PotPass> {
  const { deps, landing, chain, state } = run;
  const usdc = deps.usdc ?? (deps.usdc = createUsdcState());
  const pass: PotPass = { attempted: 0, progress: false, listed: false };
  const [held, checked] = [new Set<string>(), new Set<string>()];
  let at: PotAt | null = first;
  let cached: PotEntryAt[] | null = null; // a guess pot's passes list its entries once a run, not once a round (red team H1)
  for (let round = 0; round < ROUNDS && at !== null; round++) {
    const current: PotAt = at;
    const listed = needsPotEntries(current, chain);
    pass.listed ||= listed;
    const passes = isPassStage(current);
    let entries: PotEntryAt[] | null = null;
    if (listed) {
      entries = passes && cached !== null ? cached : await withRetry(() => listPotEntries(landing.rpc, current.address));
      if (passes) cached = entries;
    }
    let steps = planPot(current, entries, chain).filter(mayTry(run, held));
    steps = await withRecountClaims(deps, landing, current, steps, run.nowMs, run.minSlot ?? null); // every recount carries the claim (Sprint 53)
    if (current.pot.currency === Currency.Usdc && steps.length > 0) {
      const split = await releaseHolds({ landing, usdc }, current.pot.mint, steps, checked);
      for (const key of split.still) {
        held.add(key);
        deps.alerter?.alert("payout_held", current.address, { step: key, recipients: usdc.held.get(key)?.length ?? 0 });
      }
      remember(state, current, split.still);
      steps = split.ready;
    }
    const eligible = steps.slice(0, STEPS_PER_ROUND);
    if (eligible.length === 0) break;
    const results: ItemResult[] = [];
    let newHeld = 0;
    // The passes from the second on are bounded a day (guess-budget.ts): past it the pot waits for the next day, alerted once a day. The bound
    // holds a transaction that counts (a tally or a recount) and never `pot_finalize` (Sprint 53, red team M1); what it counts is what landed (L5).
    const limited = passes && bounded(current, deps.memory);
    const rider = rideFinalize(current, steps, eligible);
    const size = Math.max(1, landing.batchMax);
    for (const part of rider === null ? chunks(eligible, size) : chunksFromEnd([...eligible, rider], size)) {
      if (!run.inBudget()) break; // the run's time is checked between transactions, not only between pots
      const counts = limited && part.some((s) => s.kind === "tally" || s.kind === "guessRecount");
      // The day's call budget (call-budget.ts) holds a pass's work that can wait, never the last count that `pot_finalize` rides (D27).
      if (passes && part.some((s) => s.kind === "tally" || s.kind === "guessRecount") && heldByCalls(deps.memory, current, chain)) {
        sayCallsSpent(deps, deps.memory, run.nowMs);
        break;
      }
      if (counts && sendsSpent(deps.memory, current, chain)) {
        sayDailyBound(deps, current, chain, landing.batchMax);
        break;
      }
      const out = await land(run, current, part);
      if (counts) noteSends(deps.memory, current.address, chain.unixTimestamp, transactionsOf(out.results));
      results.push(...out.results.filter((x) => !(isRide(x.key) && x.outcome !== "landed"))); // a ride that was refused is no step
      for (const key of out.held) {
        if (!held.has(key)) newHeld++;
        held.add(key);
      }
      remember(state, current, out.held);
    }
    for (const r of results) record(run, current, r);
    if (deps.alerter)
      alertInvariants({ alerter: deps.alerter as Alerter, raised: state.raised }, current.address, results);
    // A landed reserve (`PayoutReserved` only) moved nothing: it is no progress and takes no place of the bound.
    const sent = results.filter((r) => !(r.outcome === "landed" && reservedOnly(r)));
    pass.attempted += sent.length;
    const done = new Set(results.filter((r) => r.outcome === "landed").map((r) => r.key));
    // A recount that lands starts the next pass: said now, because a pot that confirms and closes inside one run is never in a later view.
    if (eligible.some((s) => s.kind === "guessRecount" && done.has(potStepKey(s)))) {
      sayExtraPass(deps, current, current.pot.guess.pass + 1, chain.unixTimestamp);
      noteCarried(deps.memory, current, current.pot.guess.pass + 1); // our claim started that pass: if it fails, the claim is read again
    }
    if (cached !== null) {
      cached = afterLanded(cached, eligible.filter((s) => done.has(potStepKey(s))), current.pot.guess.pass);
    }
    if (sent.some((r) => r.outcome === "landed")) {
      pass.progress = true;
      at = await reread(landing, current);
    } else if (newHeld === 0 || steps.length <= eligible.length) break; // else the steps behind the held ones
  }
  return pass;
}

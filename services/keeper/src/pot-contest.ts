/**
 * Purpose: the keeper's stage-1 re-read of a contested POT (QUESTION-FORMATS-SPEC 1.0.5 section 7.8; Sprint 55, lane qs; contest.ts's twin for
 *          kind 19, whose rules it keeps): a team key opens the contest (`team_pot_open_contest`, never the keeper's act); from then on any
 *          wallet may re-prove the Cake's records with `pot_reread`, a page at a time from the cursor the Pot keeps (pot-reread-page.ts). Each
 *          contested pot at stage 1 is its own try with its own back-off. The page is SIMULATED through RPC B first. The same reading before
 *          stage 1's deadline is refused by design (`RereadBeforeTimelock`): waited out, never a failure. A different reading, or a Cake no
 *          later read can prove (a counter, a pool), sends the question to stage 2 and alerts the team once (`contest_reread_differs`); a page
 *          that agrees but leaves records moves the cursor and the next page follows next cycle. A price Cake whose proofs cannot all be had
 *          is re-read with none, which the program sends to stage 2, and alerted once (decision 21, as kind 19). A race's touch the book lacked
 *          (`scan.late`, kept until the pot is final, its proof found again after a restart: pot-reread-page.ts) goes as the search proof on the completing page; a search the program refuses is dropped and told once, so a
 *          bad search never blocks the page that proves the rest. Sends go through the landing (behind KEEPER_SETTLE; off: simulate and alert).
 *          Cost: one simulation through RPC B a pot-try, one send; a pot waiting for its timelock simulates once (the wait is learnt from the refusal).
 *          With KEEPER_SETTLE off a page that simulates fine is NOT sent, and the pot waits `NOT_SENT_WAIT_SECS` (10 minutes) before its next try
 *          (a reading that changes meanwhile is alerted up to 600 s late: decided [FD 2026-12-05, "Aceitar as três (Recomendado)"]; before the fix round: one simulation, and for a price pot whose proofs are not on chain up to 24 reads, EVERY cycle until stage 1 ended).
 * Version: 0.2.0 (the fix round: the back-off while KEEPER_SETTLE is off, the alert's wording)
 * Sprint:  55 (lane qs)
 */
import type { TransactionSigner } from "@solana/kit";
import { ContestStage, potPublicState, Status } from "@brot/sdk/read";
import { buildPotReread, simulate } from "@brot/sdk/tx";

import type { ContestDeps, ContestReport } from "./contest";
import type { ChainView } from "./chain";
import { landItems, type LandingContext } from "./landing";
import type { PagePlan } from "./pot-reread-page";
import type { PotAt } from "./pot-chain";
import { simulationMessage } from "./send";

/** What the setup gives the task: the page's proofs for a pot (pot-reread-page.ts's `planPage`, with the keeper's own memory and keys). */
export type PotContestDeps = ContestDeps & { potPage?: (at: PotAt, mayPost: boolean) => Promise<PagePlan> };
type Log = (event: string, fields: Record<string, unknown>) => void;

/** With KEEPER_SETTLE off, a page that simulated and was not sent is not tried again for this long. */
export const NOT_SENT_WAIT_SECS = 600n;

const stage1 = (at: PotAt) => at.pot.status === Status.Contested && at.pot.contestState === ContestStage.Stage1 && at.cake !== null;

/** One cycle's stage-1 pages for the contested pots of `view`, added to `report`. */
export async function potContestTask(deps: PotContestDeps, landing: LandingContext, view: ChainView, send: boolean, report: ContestReport, log: Log) {
  const now = view.chain.unixTimestamp;
  for (const at of (view.pots ?? []).filter(stage1)) {
    const failing = deps.failures?.get(at.address);
    if (failing && now < failing.until) {
      report.waiting++;
      continue;
    }
    try {
      await pageOne(deps, landing, view, at, send, report, log);
      deps.failures?.delete(at.address);
    } catch (error) {
      const tries = (failing?.tries ?? 0) + 1;
      deps.failures?.set(at.address, { tries, until: now + BigInt(Math.min(3_600, 60 * 2 ** (tries - 1))) });
      report.refused++;
      log("pot-reread-error", { pot: at.address, tries, detail: error instanceof Error ? error.message : String(error) });
    }
  }
}

async function pageOne(deps: PotContestDeps, landing: LandingContext, view: ChainView, at: PotAt, send: boolean, report: ContestReport, log: Log) {
  const state = potPublicState(at.pot, view.chain);
  const pot = at.address;
  if (state.contestLapsed || state.finalSince !== null || !deps.potPage) return; // final or lapsed: the settlement plan's
  const until = deps.waits.get(pot);
  if (until !== undefined && view.chain.unixTimestamp < until) {
    report.waiting++;
    return;
  }
  let plan = await deps.potPage(at, send);
  if (plan.proofless) {
    const why = send ? "a price proof is missing" : "a price proof is missing, and KEEPER_SETTLE is off so none is posted";
    deps.alerter.alert("contest_reread_differs", `${pot}:proofs`, { stage: 1, why });
  }
  const payer = landing.payer as TransactionSigner;
  let ix = await buildPotReread({ pot, proofs: plan.proofs });
  let sim = await simulate(deps.rpcB, simulationMessage(payer, [ix]));
  report.simulated++;
  if (!sim.ok && plan.searched) {
    // The search proof is the keeper's guess at a touch the book lacked: refused, it is dropped, so the page proves the rest.
    deps.alerter.alert("contest_reread_differs", `${pot}:search`, { stage: 1, why: sim.errorName ?? "the search proof was refused" });
    plan = { ...plan, proofs: plan.proofs.slice(0, -1), searched: false };
    ix = await buildPotReread({ pot, proofs: plan.proofs });
    sim = await simulate(deps.rpcB, simulationMessage(payer, [ix]));
    report.simulated++;
  }
  if (!sim.ok) {
    if (sim.errorName === "RereadBeforeTimelock") {
      const ends = state.contestTimelockEndsAt ?? at.pot.contestStageEndsAt;
      deps.waits.set(pot, ends);
      report.waiting++;
      log("pot-reread-waiting", { pot, detail: "the same reading: it ends the question from stage 1's deadline", until: Number(ends) });
    } else {
      report.refused++;
      log("pot-reread-refused", { pot, detail: sim.errorName ?? "simulation failed" });
    }
    return;
  }
  deps.waits.delete(pot);
  const event = sim.events.find((e) => e.name === "PotReread");
  const agreed = event?.name === "PotReread" && event.data.agreed === true;
  if (!agreed) {
    report.differs++;
    deps.alerter.alert("contest_reread_differs", pot, { stage: 1, contestEndsAt: Number(at.pot.contestStageEndsAt), searched: plan.searched });
  }
  if (!send) {
    deps.waits.set(pot, view.chain.unixTimestamp + NOT_SENT_WAIT_SECS); // nothing will change by trying every cycle
    return void log("pot-reread-not-sent", { pot, agreed, detail: "KEEPER_SETTLE is off" });
  }
  const [result] = await landItems(landing, [{ key: `reread:${pot}:${at.pot.stageOneCursor}`, kind: "reread", ix }]);
  if (result?.outcome === "landed") report.sent++;
  if (result?.outcome === "refused" || result?.outcome === "failed") report.refused++;
  log(`pot-reread-${result?.outcome ?? "none"}`, { pot, agreed, cursor: at.pot.stageOneCursor, detail: result?.detail ?? null });
}

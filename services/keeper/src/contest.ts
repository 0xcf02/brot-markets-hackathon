/**
 * Purpose: the contest exit the keeper takes (Sprint 14; TP §3.4.7, the founder's answer to D2): the stage-1
 *          re-read. It never sends a team's or the admin's act (`team_open_contest`, `admin_decide_contest`). Only a
 *          keeper with RPC B configured (the standby's independent read) re-reads, and it simulates `reread_campaign`
 *          through RPC B first. A matching re-read before stage 1's deadline is refused by design
 *          (`RereadBeforeTimelock`): logged as expected, never as a failure, and simulated again only from that
 *          deadline (the SDK view's `contestTimelockEndsAt`). A matching one after it pays (the snapshot runs) and is
 *          sent; a different reading sends the contest to the admin (stage 2), is sent at once, and alerts the team.
 *          Sends take the landing path: behind KEEPER_SETTLE (off: the simulation and the alert only) and the dry run.
 *          A lapsed contest is the settlement plan's (`finalize_campaign`).
 *          Since Sprint 47, kind 19 re-reads with its price records' proofs after the six slots (`cakeProofs`); since its
 *          fix round [ORCH 2026-11-24, decision 21], without every proof it re-reads with none (stage 2) and alerts once;
 *          kind 19 goes last, and each campaign has its own try and back-off. With KEEPER_SETTLE off a re-read that simulates fine is NOT sent,
 *          and the campaign waits `NOT_SENT_WAIT_SECS` (10 minutes, the pots' wait too) before its next try: nothing changes by simulating
 *          it every cycle; a reading that changes meanwhile is therefore alerted up to 600 s late, against stages of an hour or more, and with KEEPER_SETTLE on
 *          nothing waits (Sprint 56; the wait, on every kind, is decided [FD 2026-12-05, "Aceitar as três (Recomendado)"]; before: one simulation through RPC B a cycle, and a kind 19 one with its proofs' reads).
 * Version: 0.5.0 (Sprint 56: the back-off while KEEPER_SETTLE is off; 0.4.0, Sprint 55: the contested pots, pot-contest.ts; 0.3.0, Sprint 47's fix round; 0.2.0, Sprint 47: kind 19's proofs; 0.1.0, Sprint 14)
 * Sprint:  14 (lane L14K: the keeper learns the contest's exits); 47 (lane qs); 56 (lane qc)
 */
import type { Address, TransactionSigner } from "@solana/kit";
import { ContestStage, Status, publicState, type Campaign, type SolanaRpc } from "@brot/sdk/read";
import { buildRereadCampaign, simulate } from "@brot/sdk/tx";

import type { Alerter } from "./alert";
import { cakeRereadIx } from "./cake-ix";
import { CAKE_KIND } from "./cake-rules";
import type { ChainView } from "./chain";
import { landItems, type LandingContext } from "./landing";
import { log as journal } from "./log";
import { NOT_SENT_WAIT_SECS, potContestTask, type PotContestDeps } from "./pot-contest";
import { simulationMessage } from "./send";

export type ContestDeps = {
  rpcB: SolanaRpc;
  alerter: Alerter;
  /** Per campaign, the chain time a matching re-read waits for (stage 1's deadline), learnt from its refusal. */
  waits: Map<string, bigint>;
  log?: (event: string, fields: Record<string, unknown>) => void;
  /** Sprint 47: a kind 19 Cake's price proofs in subject order (stage1-proofs.ts), posted only when `mayPost`; `null`
   *  when one cannot be had. */
  cakeProofs?: (cake: Address, mayPost: boolean) => Promise<Address[] | null>;
  /** Sprint 47's fix round: per campaign, the failed tries and the chain time of the next. */
  failures?: Map<string, { tries: number; until: bigint }>;
};

export type ContestReport = { simulated: number; waiting: number; differs: number; sent: number; refused: number };

/** The stage-1 re-reads of one cycle; `send` is KEEPER_SETTLE (off: simulate and alert, send nothing). */
export async function contestTask(
  deps: PotContestDeps,
  landing: LandingContext,
  view: ChainView,
  send: boolean,
): Promise<ContestReport> {
  const log = deps.log ?? journal;
  const report: ContestReport = { simulated: 0, waiting: 0, differs: 0, sent: 0, refused: 0 };
  const now = view.chain.unixTimestamp;
  // Since Sprint 47's fix round: kind 19 last, and each campaign in its own try with a back-off, so one that throws
  // never stops another's re-read (coordinator H1, red team H3) [ORCH 2026-11-24].
  const contested = view.campaigns
    .filter(({ campaign: c }) => c.status === Status.Contested && c.contestStage === ContestStage.Stage1)
    .sort((a, b) => Number(a.campaign.kind === CAKE_KIND) - Number(b.campaign.kind === CAKE_KIND));
  for (const { address, campaign: c } of contested) {
    const failing = deps.failures?.get(address);
    if (failing && now < failing.until) {
      report.waiting++;
      continue;
    }
    try {
      await rereadOne(deps, landing, view, address, c, send, report, log);
      deps.failures?.delete(address);
    } catch (error) {
      const tries = (failing?.tries ?? 0) + 1;
      deps.failures?.set(address, { tries, until: now + BigInt(Math.min(3_600, 60 * 2 ** (tries - 1))) });
      report.refused++;
      log("reread-error", { campaign: address, tries, detail: error instanceof Error ? error.message : String(error) });
    }
  }
  await potContestTask(deps, landing, view, send, report, log); // Sprint 55: the contested pots' pages (pot-contest.ts)
  return report;
}

/** One campaign's stage-1 re-read (module documentation). */
async function rereadOne(
  deps: ContestDeps,
  landing: LandingContext,
  view: ChainView,
  address: Address,
  c: Campaign,
  send: boolean,
  report: ContestReport,
  log: (event: string, fields: Record<string, unknown>) => void,
) {
  const contest = publicState(c, view.chain);
  if (contest.contestLapsed) return; // the settlement plan finalizes it
  const waitUntil = deps.waits.get(address);
  if (waitUntil !== undefined && view.chain.unixTimestamp < waitUntil) {
    report.waiting++;
    return;
  }
  const { ix, proofless } = await rereadIx(deps, address, c, send);
  if (proofless) {
    // Decision 21: without every proof the re-read goes with none, which the program sends to stage 2; told once.
    const why = send
      ? "a price proof is missing"
      : "a price proof is missing, and KEEPER_SETTLE is off so none is posted";
    deps.alerter.alert("contest_reread_differs", `${address}:proofs`, { stage: 1, why });
  }
  const sim = await simulate(deps.rpcB, simulationMessage(landing.payer as TransactionSigner, [ix]));
  report.simulated++;
  if (!sim.ok) {
    if (sim.errorName === "RereadBeforeTimelock") {
      const until = contest.contestTimelockEndsAt ?? c.contestEndsAt;
      deps.waits.set(address, until);
      report.waiting++;
      log("reread-waiting", {
        campaign: address,
        detail: "the same reading: it pays from stage 1's deadline",
        until: Number(until),
      });
    } else {
      report.refused++;
      log("reread-refused", { campaign: address, detail: sim.errorName ?? "simulation failed" });
    }
    return;
  }
  deps.waits.delete(address);
  const reread = sim.events.find((event) => event.name === "CampaignReread");
  const same = reread?.name === "CampaignReread" && reread.data.same;
  if (!same) {
    report.differs++;
    deps.alerter.alert("contest_reread_differs", address, { stage: 1, contestEndsAt: Number(c.contestEndsAt) });
  }
  if (!send) {
    deps.waits.set(address, view.chain.unixTimestamp + NOT_SENT_WAIT_SECS); // nothing will change by trying every cycle
    log("reread-not-sent", { campaign: address, same, detail: "KEEPER_SETTLE is off" });
    return;
  }
  const [result] = await landItems(landing, [{ key: `reread:${address}`, kind: "reread", ix }]);
  if (result?.outcome === "landed") report.sent++;
  if (result?.outcome === "refused" || result?.outcome === "failed") report.refused++;
  log(`reread-${result?.outcome ?? "none"}`, { campaign: address, same, detail: result?.detail ?? null });
}

/**
 * Kind 19 re-reads with its price records' proofs (none for a Cake on another source: stage 2 by the program); a
 * proof that cannot be had, or may not be posted (`send` off), leaves the re-read with none (`proofless`).
 */
async function rereadIx(deps: ContestDeps, campaign: Address, c: Campaign, send: boolean) {
  if (c.kind !== CAKE_KIND || !deps.cakeProofs)
    return { ix: await buildRereadCampaign({ campaign, metricAccount: c.metricAccount }), proofless: false };
  const proofs = await deps.cakeProofs(c.metricAccount, send);
  return { ix: await cakeRereadIx(campaign, c.metricAccount, proofs ?? []), proofless: proofs === null };
}

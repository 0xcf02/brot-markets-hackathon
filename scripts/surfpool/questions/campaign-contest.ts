/**
 * Purpose: a campaign's contest on the surfnet (QUESTION-FORMATS-SPEC 7.8): a team key opens stage 1 inside the review window, every entry
 *          is tallied, the clock goes past stage 1's 24 hours, any wallet re-reads the result and, when the re-read cannot prove it by
 *          itself (a Clock, a pool), the admin decides at stage 2. The campaign is `Settling` after it.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part B: moved out of ./campaign-flow.ts)
 */
import type { Address } from "@solana/kit";

import { ContestDecision, ContestStage, Outcome, Status, VoidReason } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { expectOk, send } from "../../validator/rpc";
import { readCampaign, tallyAll, type Cx } from "./campaign-flow";
import { advance, nowOf } from "./world";

/** How a contest ends: `stage` 1 (the re-read proves the result again) or 2 (the admin decides); `void`: the admin's decision is a void. */
export type Plan = {
  stage: 1 | 2;
  void?: boolean;
  /** The proof a price re-read needs, made once stage 1's 24 hours have passed: a proof must be fresh. */ proof?: () => Promise<Address>;
};

/**
 * The contest (QUESTION-FORMATS-SPEC 7.8): a team key opens stage 1 inside the window and every entry is tallied. Stage 1: the clock
 * goes past its 24 hours and any wallet re-reads the result (`extra`: a Cake's re-proofs); the same result ends it. Stage 2 (a read no
 * later read can prove, or `plan.void`, a decision no re-read can reach): the team sends it to the admin before stage 1 ends, or
 * the re-read leaves it contested, and the admin confirms, or voids it (`TeamOutsideCause`). The campaign is `Settling` after it;
 * the stage it ends at is ASSERTED to be the one the scenario expects, and returned.
 */
export async function contestAndReread(
  cx: Cx,
  campaign: Address,
  metric: Address,
  extra: Address[] = [],
  plan: Plan = { stage: 1 },
) {
  const { w } = cx;
  const open = await B.buildTeamOpenContest({ teamMember: w.team, campaign, stage: ContestStage.Stage1 });
  expectOk(await send(w.rpc, w.team, [open]), "team_open_contest");
  await tallyAll(cx);
  if (plan.void) {
    const up = await B.buildTeamOpenContest({ teamMember: w.team, campaign, stage: ContestStage.Stage2 });
    expectOk(await send(w.rpc, w.team, [up]), "team_open_contest (stage 2)");
  } else {
    const stage = await readCampaign(cx, campaign);
    await advance(w, stage.contestEndsAt - (await nowOf(w)) + 5n);
    const sent = await send(w.rpc, cx.keeper, [
      await B.buildRereadCampaign({
        campaign,
        metricAccount: metric,
        extraProofs: extra,
        proofAccount: await plan.proof?.(),
      }),
    ]);
    expectOk(sent, "reread_campaign");
  }
  let after = await readCampaign(cx, campaign);
  if (after.status === Status.Contested) {
    // The re-read could not prove the result by itself (a Clock read long after the deadline), or the team sent it up: the admin decides.
    const decide = await B.buildAdminDecideContest({
      ...{ admin: w.admin, campaign, noteHash: new Uint8Array(32).fill(9) },
      decision: plan.void ? ContestDecision.Void : ContestDecision.Confirm,
      voidReason: plan.void ? VoidReason.TeamOutsideCause : VoidReason.None,
    });
    expectOk(await send(w.rpc, w.admin, [decide]), "admin_decide_contest");
    after = await readCampaign(cx, campaign);
  }
  if (after.status !== Status.Settling) throw new Error(`the contest left the campaign in status ${after.status}`);
  if (after.contestStage !== plan.stage)
    throw new Error(`the contest ended at stage ${after.contestStage}, the scenario expects ${plan.stage}`);
  if (plan.void && after.outcome !== Outcome.Void) throw new Error(`the admin's void left outcome ${after.outcome}`);
  return after.contestStage;
}

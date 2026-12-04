/**
 * Purpose: a campaign's contest on the surfnet (QUESTION-FORMATS-SPEC 7.8): a team key opens stage 1 inside the review window, every entry
 *          is tallied, the clock goes past stage 1's 24 hours, any wallet re-reads the result and, when the re-read cannot prove it by
 *          itself (a Clock, a pool), the admin decides at stage 2. The campaign is `Settling` after it.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part B: moved out of ./campaign-flow.ts)
 */
import type { Address } from "@solana/kit";

import { ContestDecision, ContestStage, Status } from "@brot/sdk/read";
import * as B from "@brot/sdk/tx";

import { expectOk, send } from "../../validator/rpc";
import { readCampaign, tallyAll, type Cx } from "./campaign-flow";
import { advance, nowOf } from "./world";

/**
 * The contest (QUESTION-FORMATS-SPEC 7.8, stage 1): a team key opens it inside the window, every entry is tallied, the clock goes
 * past stage 1's 24 hours and any wallet re-reads the result (`extra`: a Cake's re-proofs); the same result ends it, and the
 * campaign is `Settling` at once.
 */
export async function contestAndReread(cx: Cx, campaign: Address, metric: Address, extra: Address[] = []) {
  const { w } = cx;
  const open = await B.buildTeamOpenContest({ teamMember: w.team, campaign, stage: ContestStage.Stage1 });
  expectOk(await send(w.rpc, w.team, [open]), "team_open_contest");
  await tallyAll(cx);
  const stage = await readCampaign(cx, campaign);
  await advance(w, stage.contestEndsAt - (await nowOf(w)) + 5n);
  const sent = await send(w.rpc, cx.keeper, [
    await B.buildRereadCampaign({ campaign, metricAccount: metric, extraProofs: extra }),
  ]);
  expectOk(sent, "reread_campaign");
  let after = await readCampaign(cx, campaign);
  if (after.status === Status.Contested) {
    // The re-read could not prove the result by itself (a Clock read long after the deadline): stage 2, the admin decides.
    const decide = await B.buildAdminDecideContest({
      ...{ admin: w.admin, campaign, decision: ContestDecision.Confirm, noteHash: new Uint8Array(32).fill(9) },
    });
    expectOk(await send(w.rpc, w.admin, [decide]), "admin_decide_contest");
    after = await readCampaign(cx, campaign);
  }
  if (after.status !== Status.Settling) throw new Error(`the contest left the campaign in status ${after.status}`);
  return after.contestStage;
}

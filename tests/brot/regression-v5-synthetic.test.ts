/**
 * Purpose: the regression proof's synthetic layer, in SOL (QUESTION-FORMATS-SPEC 1.0.2 section 15; Sprint 45's fix
 *          round): campaigns the deployed ELF opens and joins (`regression-v5-synthetic.ts`), copied into a world running
 *          this tree's build, then driven on both through the same steps and compared after each (outcomes, decoded and
 *          raw events, every touched account). BTC/USD kind 0 and kind 8, a baker on each side and a sponsor's sealed
 *          entry, through YES, NO, a stale-feed void, a team void, the admin's contest void, a contest left to lapse,
 *          and from InReview, Settling and Contested states the deployed ELF reached before the fork. The test's config
 *          is the kit's (kind 8 switched on for every origin, `p1-support.ts`). With a deployed ELF that predates P-1, a
 *          guard shows the proof sees P-1's byte. USDC, prizes, vouchers and Turbo: `regression-v5-extras.test.ts`.
 *          Needs the SBF build (devnet). Filter: `bun test tests/ -t "the regression proof, synthetic"`.
 * Version: 0.1.0
 * Sprint:  45 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { ContestDecision, ContestStage } from "@brot/sdk/read";
import {
  buildAdminDecideContest,
  buildTeamConfirmResult,
  buildTeamOpenContest,
  buildTeamVoidCampaign,
} from "@brot/sdk/tx";

import { BTC_PRICE, join, openPriceCampaign } from "./flows";
import type { RolesWorld } from "./free-openings";
import { p1World, version } from "./p1-support";
import * as P from "./program";
import { capture, deployedPredatesP1 } from "./regression-v5-capture";
import { finish, tallyAll } from "./regression-v5-finish";
import { asDeployed, both, stepOk, type Pair } from "./regression-v5-kit";
import { fork, onDeployed, resolveBoth, type How } from "./regression-v5-synthetic";
import { sealedEntry } from "./sealed-support";
import { finalize, resolve, tallyAll as tallyOne } from "./sealed-flows";
import { expectOk, fundedWallet, send } from "./setup";

const NOTE = new Uint8Array(32).fill(45);
type Before = "open" | "review" | "settling" | "contested";

/** A BTC/USD campaign of `kind` opened by the deployed ELF: a baker on YES and one on NO, a sealed entry on YES; then
 * brought to `before` on the deployed ELF alone; then the pair. */
async function forked(kind: number, before: Before = "open") {
  const { value, touched } = await onDeployed(async () => {
    const w = await p1World("unset");
    const over = { kind, expectedParamsVersion: await version(w), ...(kind === 8 ? { target: BTC_PRICE } : {}) };
    const opened = await openPriceCampaign(w, w.creator, over);
    expectOk(opened.sent);
    const { campaign } = opened;
    const bakers: KeyPairSigner[] = [];
    for (const [i, side] of [P.Side.Yes, P.Side.No].entries()) {
      bakers.push(await fundedWallet(w));
      expectOk(await join(w, bakers[i]!, campaign, { side, amount: BigInt(i + 1) * P.SOL }));
    }
    const sponsor = await fundedWallet(w, 1_000n);
    expectOk(await sealedEntry(w, sponsor, campaign, { side: P.Side.Yes }));
    if (before !== "open") {
      await resolve(w, campaign, "no");
      await tallyOne(w, campaign, [...bakers.map((b) => b.address), sponsor.address]);
    }
    if (before === "settling") await finalize(w, campaign);
    if (before === "contested") await openContest(w, campaign);
    return { w, campaign };
  });
  return { w: value.w, campaign: value.campaign, p: await fork(value.w, touched) };
}

/** Run on the deployed ELF alone (`forked`), so the act reaches it as it reads it (`asDeployed`, Sprint 58). */
const openContest = async (w: RolesWorld, campaign: Address) => {
  const ix = await buildTeamOpenContest({ teamMember: w.team, campaign, stage: ContestStage.Stage1 });
  return expectOk(await send(w, [asDeployed(ix)]));
};

/** Resolution `how`, then the rest from where it stands. */
async function resolved(kind: number, how: How) {
  const { p, campaign } = await forked(kind);
  await resolveBoth(p, campaign, how);
  return finish(p, campaign);
}

describe("the regression proof, synthetic", () => {
  for (const [kind, hows] of [
    [P.ReaderKind.PriceTouch, ["yes", "no", "stale"]],
    [P.ReaderKind.PriceAtClose, ["yes", "no", "stale"]],
  ] as const) {
    for (const how of hows) {
      test(`kind ${kind}, ${how}: the deployed ELF's campaign settles the same on the new build`, async () => {
        expect(await resolved(kind, how)).toContain("close_campaign");
      });
    }
  }

  test("a team void of an automatic void, and a team confirm, settle the same", async () => {
    for (const act of ["void", "confirm"] as const) {
      const { w, p, campaign } = await forked(P.ReaderKind.PriceTouch);
      await resolveBoth(p, campaign, act === "void" ? "stale" : "no");
      await tallyAll(p, campaign);
      const ix =
        act === "void"
          ? await buildTeamVoidCampaign({
              teamMember: w.team,
              campaign,
              reason: P.VoidReason.TeamHouseFailure,
              noteHash: NOTE,
            })
          : await buildTeamConfirmResult({ teamMember: w.team, campaign });
      await stepOk(p, `team ${act}`, ix);
      expect(await finish(p, campaign)).toContain("close_campaign");
    }
  });

  test("the admin's contest decisions, void and confirm, settle the same", async () => {
    for (const decision of [ContestDecision.Void, ContestDecision.Confirm]) {
      const { w, p, campaign } = await forked(P.ReaderKind.PriceTouch);
      await resolveBoth(p, campaign, "no");
      await tallyAll(p, campaign);
      for (const stage of [ContestStage.Stage1, ContestStage.Stage2] as const)
        await stepOk(p, `contest stage ${stage}`, await buildTeamOpenContest({ teamMember: w.team, campaign, stage }));
      const voidReason = decision === ContestDecision.Void ? P.VoidReason.StaleFeed : 0;
      const decide = await buildAdminDecideContest({ admin: w.admin, campaign, decision, voidReason, noteHash: NOTE });
      await stepOk(p, "admin_decide_contest", decide);
      expect(await finish(p, campaign)).toContain("close_campaign");
    }
  });

  for (const before of ["review", "settling", "contested"] as const) {
    test(`from ${before}, as the deployed ELF left it, settles the same`, async () => {
      const { p, campaign } = await forked(P.ReaderKind.PriceTouch, before);
      expect(await finish(p, campaign)).toContain("close_campaign");
    });
  }

  test.skipIf(!deployedPredatesP1(capture()))(
    "the comparison sees P-1: the same stale void holding the byte at 1 settles otherwise on the new build",
    async () => {
      const { p, campaign } = await forked(P.ReaderKind.PriceTouch);
      setByte(p, campaign, 1);
      await resolveBoth(p, campaign, "stale");
      await expect(finish(p, campaign)).rejects.toThrow(/differ/);
    },
  );
});

/** P-1's byte written in both worlds: only a build that reads it pays differently. */
function setByte(p: Pair, campaign: Address, byte: number) {
  both(p, (client) => {
    const account = client.svm.getAccount(campaign);
    if (!account.exists) throw new Error("no campaign");
    const data = new Uint8Array(account.data);
    data[765] = byte;
    client.svm.setAccount({ ...account, address: campaign, data });
  });
}

/**
 * Purpose: a contest no longer waits for the tally (Sprint 35's fix round, the auditor's F-01): a baker who floods a
 *          campaign with joins cannot keep the team from contesting a result inside its review window. On a real
 *          campaign with untallied joins, a team key opens the contest; `tally_late_joins` runs while the campaign is
 *          `Contested`; the admin's decision, which snapshots, is refused (`NotTallied`) until every entry is
 *          tallied, and then lands. Runs after the SBF build.
 * Version: 0.0.1
 * Sprint:  35 (the v5 release candidate's fix round)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { ContestDecision, ContestStage, decodeEntry, entryAddress } from "@brot/sdk/read";
import { buildAdminDecideContest, buildTallyLateJoins, buildTeamOpenContest } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import { houseOpened, resolveNo, rolesWorld, type RolesWorld } from "./free-openings";
import * as P from "./program";
import { accountData, expectError, expectOk, fundedWallet, send } from "./setup";

const NOTE = new Uint8Array(32).fill(7);

/** `baker`'s joins in `campaign`, tallied in one call. */
async function tallyIx(w: RolesWorld, campaign: Address, baker: KeyPairSigner) {
  const entry = decodeEntry({ owner: P.PROGRAM_ID, data: accountData(w, await entryAddress(campaign, baker.address)) });
  return buildTallyLateJoins({ campaign, baker: baker.address, from: entry.joinsTallied, to: entry.joinCount });
}

describe("a contest no longer waits for the tally (F-01)", () => {
  test("a team key contests a result with untallied joins; the tally runs while contested; the decision then lands", async () => {
    const w = await rolesWorld();
    const { campaign } = await houseOpened(w, w.opener);
    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: P.SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: 2n * P.SOL }));
    await resolveNo(w, campaign);
    expect(readCampaign(w, campaign).entries_untallied).toBe(2);

    // Before the fix the opening was refused NotTallied: here it opens, and then goes to the admin.
    for (const stage of [ContestStage.Stage1, ContestStage.Stage2] as const)
      expectOk(await send(w, [await buildTeamOpenContest({ teamMember: w.team, campaign, stage })]));
    expect(readCampaign(w, campaign).status).toBe(P.Status.Contested);

    // The decision snapshots, so it waits for the tally; the tally runs in Contested (TallyNotReady before the fix).
    const decide = async () =>
      send(w, [
        await buildAdminDecideContest({
          admin: w.admin,
          campaign,
          decision: ContestDecision.Confirm,
          voidReason: 0,
          noteHash: NOTE,
        }),
      ]);
    expectError(await decide(), "NotTallied");
    expectOk(await send(w, [await tallyIx(w, campaign, yes)]));
    expectError(await decide(), "NotTallied");
    expectOk(await send(w, [await tallyIx(w, campaign, no)]));
    expect(readCampaign(w, campaign).entries_untallied).toBe(0);
    expectOk(await decide());
    expect(readCampaign(w, campaign).status).not.toBe(P.Status.Contested);
  });
});

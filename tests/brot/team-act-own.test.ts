/**
 * Purpose: no team key judges a campaign it created (spec 1.0.1 section 5.1; Ronaldo, G-main, 2026-10-25; Sprint 25):
 *          `team_confirm_result`, `team_void_campaign` and `team_open_contest` refuse a signer that is the campaign's
 *          creator (`TeamActOnOwnCampaign`, 6250), right after the campaign is loaded, while another team key acts. Both
 *          ways a team key can be a creator: a house campaign it opened, and a paid one opened before its wallet was
 *          named to the team, whose share stays its creator's (the snapshot computes it for every origin). Runs after
 *          the SBF build.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { ContestStage, decodeEntry, entryAddress, SettleMode } from "@brot/sdk/read";
import {
  buildFinalizeCampaign,
  buildSetTeam,
  buildSettleCreatorShare,
  buildTallyLateJoins,
  buildTeamConfirmResult,
  buildTeamOpenContest,
  buildTeamVoidCampaign,
} from "@brot/sdk/tx";

import { join, readCampaign, setTeam } from "./flows";
import { houseOpened, resolveNo, rolesWorld, type RolesWorld } from "./free-openings";
import { tryOpen } from "./opening";
import * as P from "./program";
import { accountData, balance, expectError, expectOk, fundedWallet, send, setTime } from "./setup";

const NOTE = new Uint8Array(32).fill(5);

/** Each of the three acts by `member` on `campaign`: refused, as the campaign's own creator. */
async function refusedOwnActs(w: RolesWorld, member: KeyPairSigner, campaign: Address) {
  const reason = P.VoidReason.TeamOutsideCause;
  const acts = [
    await buildTeamConfirmResult({ teamMember: member, campaign }),
    await buildTeamVoidCampaign({ teamMember: member, campaign, reason, noteHash: NOTE }),
    await buildTeamOpenContest({ teamMember: member, campaign, stage: ContestStage.Stage1 }),
  ];
  for (const act of acts) expectError(await send(w, [act]), "TeamActOnOwnCampaign");
}

describe("a team act on the signer's own campaign", () => {
  test("a house campaign a team key opened: that key cannot confirm, void or contest it; another key confirms", async () => {
    const w = await rolesWorld();
    const [a, b] = await setTeam(w, w.admin, 2);
    const { campaign } = await houseOpened(w, a);
    await resolveNo(w, campaign);
    await refusedOwnActs(w, a, campaign);
    expect(readCampaign(w, campaign).status).toBe(P.Status.InReview);
    const ok = expectOk(await send(w, [await buildTeamConfirmResult({ teamMember: b, campaign })]));
    expect(ok.events.map((e) => e.name)).toEqual(["ResultConfirmed", "CampaignFinalized"]);
  });

  test("a paid campaign whose creator later joined the team: no act on it by that key; its share stays its own", async () => {
    const w = await rolesWorld();
    const { campaign } = await tryOpen(w, w.creator);
    const [yes, no] = [await fundedWallet(w), await fundedWallet(w)];
    expectOk(await join(w, yes, campaign, { side: P.Side.Yes, amount: P.SOL }));
    expectOk(await join(w, no, campaign, { side: P.Side.No, amount: 2n * P.SOL }));
    const team = [w.creator.address, w.team.address];
    expectOk(await send(w, [await buildSetTeam({ cluster: "devnet", admin: w.admin, team })]));
    await resolveNo(w, campaign);
    await refusedOwnActs(w, w.creator, campaign);
    // Every baker tallied, the window ends with no act; finalize takes the snapshot, the Loaf's 1% share its creator's.
    for (const baker of [yes, no]) {
      const entry = decodeEntry({
        owner: P.PROGRAM_ID,
        data: accountData(w, await entryAddress(campaign, baker.address)),
      });
      const tally = { campaign, baker: baker.address, from: entry.joinsTallied, to: entry.joinCount };
      expectOk(await send(w, [await buildTallyLateJoins(tally)]));
    }
    setTime(w.client, (readCampaign(w, campaign).review_ends_at as bigint) + 1n);
    expectOk(await send(w, [await buildFinalizeCampaign({ campaign })]));
    const stored = readCampaign(w, campaign);
    expect(stored).toMatchObject({ settle_mode: SettleMode.Split, creator_share_settled: false });
    const before = balance(w, w.creator.address);
    expectOk(await send(w, [await buildSettleCreatorShare({ campaign, creator: w.creator.address })]));
    expect(balance(w, w.creator.address) - before).toBe(stored.creator_share as bigint);
    expect(stored.creator_share).toBe((3n * P.SOL) / 100n);
  });
});

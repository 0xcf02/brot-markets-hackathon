/**
 * Purpose: the keeper tallies a contested campaign too (Sprint 37, lane s37a): since Sprint 35's fix round (the
 *          auditor's F-01) `tally_late_joins` runs in `Contested` and a contest no longer waits for the tally, so the
 *          plan tallies there by the program's rule (the same YES price cut-off), and the lapse's finalize waits for
 *          the tallies as the window's does. Pure cases (in review, contested, a contested YES price result before and
 *          after its cut-off is final, nothing untallied), then the program on LiteSVM: a void contested before the
 *          keeper's tally is tallied while contested, and finalized once the contest lapses.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a; Sprint 36's keeper item). The LiteSVM case needs target/deploy/brot_markets.so.
 */
import { describe, expect, test } from "bun:test";
import { ContestStage, Outcome, ReaderKind, Side, Status } from "@brot/sdk/read";
import { buildTeamOpenContest } from "@brot/sdk/tx";

import { openedCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { expectOk, send, setPriceAccount } from "../../../tests/brot/setup";
import { runCycle } from "../src/cycle";
import { pendingOf, planCampaign, tallyOpen, type Step } from "../src/settle-plan";
import { at, entryAt, KEY } from "./kit/accounts";
import { bake, keeperContext, keeperWorld, readCampaignOf, setClockTo } from "./kit/settle-world";

const NOW = 1_800_000_000n;
const HOUR = 3_600n;
const BAKER = KEY(3);
const SOL = 1_000_000_000n;
const ENTRIES = [entryAt(KEY(10), BAKER, { joinCount: 2 })];
const TALLY: Step[] = [{ kind: "tally", campaign: KEY(10), baker: BAKER, from: 0, to: 2 }];

/** A campaign with one entry of two untallied joins, its review window or its stage 1 open for hours. */
const review = (over = {}) =>
  at(10, { status: Status.InReview, reviewEndsAt: NOW + 6n * HOUR, entriesUntallied: 1, entriesOpen: 1, ...over });
const contested = (over = {}) =>
  review({
    status: Status.Contested,
    contestStage: ContestStage.Stage1,
    contestEndsAt: NOW + 20n * HOUR,
    contestStage2Secs: 172_800,
    ...over,
  });

describe("the tally in review and in a contest (F-01)", () => {
  test("in review: the joins are tallied at once, finalize only after the tallies and the window", () => {
    expect(planCampaign(review({ outcome: Outcome.No }), ENTRIES, NOW, false)).toEqual(TALLY);
    expect(planCampaign(review({ outcome: Outcome.No, entriesUntallied: 0 }), [], NOW, false)).toEqual([]);
  });

  test("contested: the joins are tallied at once, whatever the stage; the re-read and the decision are not the plan's", () => {
    for (const stage of [ContestStage.Stage1, ContestStage.Stage2]) {
      const c = contested({ outcome: Outcome.No, contestStage: stage });
      expect(tallyOpen(c.campaign, NOW)).toBe(true);
      expect(planCampaign(c, ENTRIES, NOW, false)).toEqual(TALLY);
      expect(pendingOf([c], NOW)).toMatchObject({ tally: 1, contested: 1, finalize: 0 });
    }
    // Not listed yet (the first round): nothing, never a finalize the snapshot would refuse.
    expect(planCampaign(contested({ outcome: Outcome.Void }), null, NOW, false)).toEqual([]);
  });

  test("a contested YES price result is tallied only once its cut-off is final (CutoffNotFinal before)", () => {
    const proof = NOW - 30n;
    const c = contested({ kind: ReaderKind.PriceTouch, outcome: Outcome.Yes, publishTime: proof });
    expect(planCampaign(c, ENTRIES, NOW, false)).toEqual([]);
    expect(planCampaign(c, ENTRIES, proof + 60n, false)).toEqual([]);
    expect(pendingOf([c], proof + 60n).tally).toBe(0);
    expect(planCampaign(c, ENTRIES, proof + 61n, false)).toEqual(TALLY);
    expect(pendingOf([c], proof + 61n).tally).toBe(1);
    // Any other kind's YES has no cut-off to move.
    const supply = contested({ kind: ReaderKind.SupplyAtMost, outcome: Outcome.Yes, publishTime: proof });
    expect(planCampaign(supply, ENTRIES, NOW, false)).toEqual(TALLY);
  });

  test("a lapsed contest is tallied first and finalized only once nothing is untallied", () => {
    const endsAt = NOW - 1n; // stage 2's deadline passed: lapsed
    const lapsed = contested({ outcome: Outcome.No, contestStage: ContestStage.Stage2, contestEndsAt: endsAt });
    expect(planCampaign(lapsed, ENTRIES, NOW, false)).toEqual(TALLY);
    // Untallied but not listed: no finalize (`NotTallied`).
    expect(planCampaign(lapsed, null, NOW, false)).toEqual([]);
    const tallied = contested({
      outcome: Outcome.No,
      contestStage: ContestStage.Stage2,
      contestEndsAt: endsAt,
      entriesUntallied: 0,
    });
    expect(planCampaign(tallied, [], NOW, false)).toEqual([{ kind: "finalize", campaign: KEY(10) }]);
    // Nothing untallied and not lapsed: nothing to do; the window's end does not finalize a contest.
    const live = contested({ outcome: Outcome.No, entriesUntallied: 0, reviewEndsAt: NOW - 1n });
    expect(tallyOpen(live.campaign, NOW)).toBe(false);
    expect(planCampaign(live, [], NOW, false)).toEqual([]);
  });

  test("nothing untallied: no tally in any status", () => {
    for (const status of [Status.Open, Status.InReview, Status.Contested, Status.Settling, Status.Settled]) {
      const c = at(10, { status, outcome: Outcome.No, entriesUntallied: 0, reviewEndsAt: NOW + HOUR });
      expect(tallyOpen(c.campaign, NOW)).toBe(false);
      expect(planCampaign(c, ENTRIES, NOW, false).some((s) => s.kind === "tally")).toBe(false);
    }
    // And joins untallied on an Open campaign are never the settlement's.
    expect(tallyOpen(at(10, { status: Status.Open, entriesUntallied: 1 }).campaign, NOW)).toBe(false);
  });
});

describe("the keeper on the program (LiteSVM)", () => {
  test("a void contested before its tally is tallied while contested, then finalized once the contest lapses", async () => {
    const kw = await keeperWorld();
    const { campaign } = await openedCampaign(kw, kw.creator);
    await bake(kw, campaign, [
      [Side.Yes, SOL],
      [Side.No, 2n * SOL],
    ]);
    const deadline = readCampaignOf(kw, campaign).deadlineAt;
    setClockTo(kw, deadline + 120n);
    setPriceAccount(kw.client, P.BTC_USD_ACCOUNT, "pyth-btc-usd-devnet", { publishTime: deadline - 601n });
    expect((await runCycle(keeperContext(kw), false)).counts.resolved).toBe(1);
    // A team key contests before the keeper's next cycle: two entries are still untallied.
    expectOk(
      await send(kw, [await buildTeamOpenContest({ teamMember: kw.team, campaign, stage: ContestStage.Stage1 })]),
    );
    const opened = readCampaignOf(kw, campaign);
    expect({ status: opened.status, untallied: opened.entriesUntallied }).toEqual({
      status: Status.Contested,
      untallied: 2,
    });
    const tally = await runCycle(keeperContext(kw), false);
    expect(tally.settle).toMatchObject({ landed: 2, refused: 0, failed: 0 });
    const tallied = readCampaignOf(kw, campaign);
    expect({ status: tallied.status, untallied: tallied.entriesUntallied }).toEqual({
      status: Status.Contested,
      untallied: 0,
    });
    // Unread at stage 1, the contest lapses 48 hours after its deadline: the stored void stands and is finalized.
    // The same cycle then settles and closes it.
    setClockTo(kw, tallied.contestEndsAt + 48n * HOUR);
    const landed: unknown[] = [];
    const log = (event: string, fields: Record<string, unknown>) =>
      event === "settle-landed" && landed.push(fields.step);
    const lapse = await runCycle(keeperContext(kw, { log }), false);
    expect(lapse.settle).toMatchObject({ refused: 0, failed: 0 });
    expect(landed).toContain(`finalize:${campaign}`);
    expect(landed).toContain(`close:${campaign}`);
    expect(kw.client.svm.getAccount(campaign).exists).toBe(false);
  });
});

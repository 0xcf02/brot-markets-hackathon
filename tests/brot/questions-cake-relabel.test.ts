/**
 * Purpose: P-1's relabel refusal on kind 19 (QUESTION-FORMATS-SPEC 1.0.3 section 7.10; ORCH 2026-11-24, decision 13),
 *          through the binary in LiteSVM: every kind 19 campaign holds P-1's byte at 1, so neither a team key voiding
 *          in the review window nor the admin voiding at stage 2 may record `TeamOutsideCause` over a stored house
 *          failure (`HouseFailureRelabel`): a stale price record (`StaleFeed`) or a record nobody made inside its
 *          window (`MissedWindow`); `TeamHouseFailure` passes on both paths. Kinds 0 and 8, at byte 0 and at 1:
 *          ./p1-signers.test.ts. Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "kind 19 relabel"`.
 * Version: 0.1.0
 * Sprint:  47 (the fix round; the team's StaleFeed case moved here from ./questions-cake-review.test.ts)
 */
import { describe, test } from "bun:test";

import { ContestDecision, ContestStage } from "@brot/sdk/read";
import {
  buildAdminDecideContest,
  buildResolveCampaign,
  buildTeamOpenContest,
  buildTeamVoidCampaign,
} from "@brot/sdk/tx";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, openCake, proofsAt } from "./questions-cake-flow";
import { cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { expectError, expectOk, now, send, setTime } from "./setup";

const E8 = 100_000_000n;
const NOTE = new Uint8Array(32).fill(47);
type Stored = "StaleFeed" | "MissedWindow";

/** A paid SOL-against-ETH duel voided `stored` by its Cake, its campaign resolved Void and in review. */
async function voidedInReview(stored: Stored) {
  const w = await cakeWorld();
  const t0 = now(w.client);
  const ask: CakeAsk = {
    format: Format.Duel,
    subjects: [
      { source: Source.PythPrice, group: 0, feed: "SOL" },
      { source: Source.PythPrice, group: 1, feed: "ETH" },
    ],
    deadlineAt: onGrid(t0 + 7n * P.DAY),
  };
  const o = await openCake(w, ask);
  expectOk(o.sent);
  if (stored === "StaleFeed") {
    const prices: [string, bigint][] = [
      ["pyth-sol-usd-devnet", 100n * E8],
      ["pyth-eth-usd-devnet", 3_000n * E8],
    ];
    // Published 90 s after the opening's minute: recorded, marked stale.
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, await proofsAt(w, minuteOf(t0), prices, 90n))]));
  } else {
    // Nobody recorded the baselines inside the 24-hour price grace.
    setTime(w.client, minuteOf(t0) + 86_401n);
  }
  expectOk(await send(w, [cakeResolveIx(o.cake, o.campaign)]));
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: o.cake })]));
  return { w, campaign: o.campaign };
}

const REASONS = [
  [P.VoidReason.TeamOutsideCause, true],
  [P.VoidReason.TeamHouseFailure, false],
] as const;

describe("kind 19 relabel", () => {
  for (const stored of ["StaleFeed", "MissedWindow"] as const) {
    test(`P-1: a team relabel of kind 19's ${stored} void as an outside cause is HouseFailureRelabel; a house one passes`, async () => {
      for (const [reason, refused] of REASONS) {
        const { w, campaign } = await voidedInReview(stored);
        const ix = await buildTeamVoidCampaign({ teamMember: w.team, campaign, reason, noteHash: NOTE });
        const sent = await send(w, [ix]);
        if (refused) expectError(sent, "HouseFailureRelabel");
        else expectOk(sent);
      }
    });

    test(`P-1: the admin's stage-2 relabel of kind 19's ${stored} void is HouseFailureRelabel; a house one passes`, async () => {
      for (const [reason, refused] of REASONS) {
        const { w, campaign } = await voidedInReview(stored);
        for (const stage of [ContestStage.Stage1, ContestStage.Stage2] as const)
          expectOk(await send(w, [await buildTeamOpenContest({ teamMember: w.team, campaign, stage })]));
        const decision = {
          admin: w.admin,
          campaign,
          decision: ContestDecision.Void,
          voidReason: reason,
          noteHash: NOTE,
        };
        const sent = await send(w, [await buildAdminDecideContest(decision)]);
        if (refused) expectError(sent, "HouseFailureRelabel");
        else expectOk(sent);
      }
    });
  }
});

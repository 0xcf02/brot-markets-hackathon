/**
 * Purpose: question 52 on kind 10, `StakeShareAtLeast` (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 5.3 and 6.1), "Does
 *          validator V pass 3% of the stake in epoch E?", through the binary in LiteSVM on the captured vote account, in
 *          SOL and in USDC: opened by a paid opening, joined on both sides, resolved NO in E (LiteSVM's epoch stake reads
 *          zero: its YES is Mollusk's, `stake_share_mollusk.rs`), voided `MissedWindow` past E and when the deadline
 *          passes before E (a house failure: the opening fee back), and resolved NO in E with its vote account closed
 *          after the opening (red team F6: resolution reads the two stakes only), each settled to the close; the lock
 *          at E; and the question key without the deadline. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "question 52"`.
 * Version: 0.2.0 (the fix round: a closed vote account resolves; no `UnreadableAccount` row any more)
 * Sprint:  46 (the Clock and stake-share kinds)
 */
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import { clockAt, E0, firstSlot, openQuestion, opened, questionsWorld, S0, VOTE } from "./questions-clock-kit";
import { bake, settleAll } from "./questions-clock-settle";
import { setRawAccount } from "./readers";
import { expectError, expectOk, fundedWallet, now, send } from "./setup";

const WEEK = 7n * P.DAY;
const E = E0 + 1n;
const { No, Void } = P.Outcome;
const { None, MissedWindow } = P.VoidReason;
/** 3% of the cluster's stake, in bps. */
const TARGET = 300n;

const ask = (deadlineAt: bigint, usdc = false) => ({
  kind: P.ReaderKind.StakeShareAtLeast,
  metric: VOTE,
  target: TARGET,
  deadlineAt,
  epoch: E,
  usdc,
});

type Scenario = { name: string; epoch: bigint; late: boolean; closed?: boolean; outcome: number; reason: number };
const scenarios: Scenario[] = [
  { name: "NO in E, its share zero on LiteSVM", epoch: E, late: false, outcome: No, reason: None },
  { name: "past E the window is missed", epoch: E + 1n, late: false, outcome: Void, reason: MissedWindow },
  { name: "the deadline passed before E: missed", epoch: E0, late: true, outcome: Void, reason: MissedWindow },
  {
    name: "the vote account closed after the opening: the stakes still answer, NO",
    epoch: E,
    late: true,
    closed: true,
    outcome: No,
    reason: None,
  },
];

describe("question 52: a validator above 3% of the stake in epoch E (kind 10)", () => {
  for (const usdc of [false, true])
    for (const s of scenarios)
      test(`${usdc ? "USDC" : "SOL"}: ${s.name}, settled to the close`, async () => {
        const w = await questionsWorld();
        const deadlineAt = now(w.client) + WEEK;
        const o = await opened(w, ask(deadlineAt, usdc));
        const { bakers, stake, spent } = await bake(w, o.campaign, usdc);
        const unix = s.late ? deadlineAt + 1n : deadlineAt - P.DAY;
        clockAt(w, { slot: firstSlot(s.epoch) + 1_000n, epoch: s.epoch, unix });
        if (s.closed) setRawAccount(w.client, VOTE, new Uint8Array(0), P.SYSTEM_PROGRAM_ID);
        expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: VOTE })]));
        const c = readCampaign(w, o.campaign);
        expect([c.outcome, c.void_reason, c.observed_value]).toEqual([s.outcome, s.reason, 0n]);
        const settled = await settleAll(w, o.campaign, bakers);
        expect(settled.gone).toBe(true);
        if (s.outcome === No) {
          // The YES baker gets its rents back only (what it spent beyond the stake, in SOL).
          expect(settled.paid[0]).toBe(spent[0]! - stake);
          expect(settled.paid[1]! - (spent[1]! - stake) > stake + (c.prize_lamports as bigint)).toBe(true);
          return;
        }
        expect(settled.paid).toEqual(spent);
        // MissedWindow is the house's failure: the opening fee comes back with the prize.
        expect(s.reason).toBe(MissedWindow);
        expect(settled.toOpener).toBe((c.prize_lamports as bigint) + (c.opening_fee_lamports as bigint));
      });

  test("joins lock at E's start, and the question's key leaves the deadline out", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    const o = await opened(w, ask(deadlineAt));
    const amount = P.SOL;
    expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount }));
    // The same vote account, target and epoch with another deadline is the same question.
    expectError((await openQuestion(w, ask(deadlineAt + P.DAY))).sent, "DuplicateQuestion");
    expectOk((await openQuestion(w, { ...ask(deadlineAt + P.DAY), target: TARGET + 1n })).sent);
    clockAt(w, { slot: firstSlot(E), epoch: E, unix: now(w.client) });
    expectError(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.No, amount }), "OutcomeKnowable");
    expect(S0 < firstSlot(E)).toBe(true);
  });
});

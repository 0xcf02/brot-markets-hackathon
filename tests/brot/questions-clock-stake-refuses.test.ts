/**
 * Purpose: what kinds 9 and 10 refuse, through the binary in LiteSVM (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 3.4 and
 *          12): every opening path while the formats section is unset (fail closed) or the kind is off; a Clock target
 *          certain or impossible at birth, at both paces to the slot, already reached, or past a u64; an account no
 *          sysvar program owns; a share no vote account passes or already reached; joins at the target and joins the
 *          paces decide (red team F5); the credit and house paths opening both kinds. `values_public` and devnet's
 *          EpochSchedule sysvar: ./questions-clock-stake-gate.test.ts. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kinds 9 and 10"`.
 * Version: 0.2.0 (the fix round)
 * Sprint:  46 (the Clock and stake-share kinds)
 */
import { describe, expect, test } from "bun:test";
import { address } from "@solana/kit";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { DEFAULT_SWITCHES } from "./config-defaults";
import { join, readCampaign } from "./flows";
import * as I from "./instructions";
import * as P from "./program";
import {
  CLOCK_SYSVAR,
  clockAt,
  E0,
  EPOCH_SCHEDULE_SYSVAR,
  firstSlot,
  openQuestion,
  questionsWorld,
  S0,
  VOTE,
  type Ask,
  type Path,
} from "./questions-clock-kit";
import { V1_ON } from "./usdc-support";
import { expectError, expectOk, fundedWallet, now, send } from "./setup";

const WEEK = 7n * P.DAY;
const PATHS: Path[] = ["paid", "credit", "house"];
const clockKind = (deadlineAt: bigint, target: bigint, path?: Path): Ask => ({
  kind: P.ReaderKind.ClockAtLeast,
  metric: CLOCK_SYSVAR,
  target,
  deadlineAt,
  path,
});
const shareKind = (deadlineAt: bigint, target: bigint, path?: Path): Ask => ({
  kind: P.ReaderKind.StakeShareAtLeast,
  metric: VOTE,
  target,
  deadlineAt,
  epoch: E0 + 1n,
  path,
});

describe("kinds 9 and 10: the openings", () => {
  test("formats_opening refuses kinds 9 and 10 on every path while the formats section is unset", async () => {
    const w = await questionsWorld({ formats: false });
    const deadlineAt = now(w.client) + WEEK;
    for (const path of PATHS) {
      expectError((await openQuestion(w, clockKind(deadlineAt, S0 + 2_000_000n, path))).sent, "FormatsSectionUnset");
      expectError((await openQuestion(w, shareKind(deadlineAt, 300n, path))).sent, "FormatsSectionUnset");
    }
  });

  test("kinds 9 and 10 switched off are refused, and open on every path once on", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    const off = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled, features_enabled: V1_ON };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, off)]));
    expectError((await openQuestion(w, clockKind(deadlineAt, S0 + 2_000_000n))).sent, "ReaderKindNotOpen");
    expectError((await openQuestion(w, shareKind(deadlineAt, 300n))).sent, "ReaderKindNotOpen");
    const on = { ...off, kinds_enabled: off.kinds_enabled | (1 << 9) | (1 << 10) };
    expectOk(await send(w, [await I.setSwitchesIx(w.admin, on)]));
    for (const [i, path] of PATHS.entries()) {
      expectOk((await openQuestion(w, clockKind(deadlineAt, S0 + 2_000_000n + BigInt(i), path))).sent);
      expectOk((await openQuestion(w, shareKind(deadlineAt, 300n + BigInt(i), path))).sent);
    }
  });

  test("clock_certain_and_impossible: a slot target at both paces to the slot", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    // A week is 604,800 s: at 1,000 ms a slot that many slots are reached at the deadline itself; at 200 ms, 3,024,000.
    expectError((await openQuestion(w, clockKind(deadlineAt, S0 + 604_800n))).sent, "AnswerCertainAtBirth");
    expectOk((await openQuestion(w, clockKind(deadlineAt, S0 + 604_801n))).sent);
    expectOk((await openQuestion(w, clockKind(deadlineAt, S0 + 3_024_000n))).sent);
    expectError((await openQuestion(w, clockKind(deadlineAt, S0 + 3_024_001n))).sent, "AnswerImpossibleAtBirth");
  });

  test("clock_target_fits: a slot target past a u64, which no Clock reaches", async () => {
    const w = await questionsWorld();
    const pastU64 = 2n ** 64n;
    expectError((await openQuestion(w, clockKind(now(w.client) + WEEK, pastU64))).sent, "AnswerImpossibleAtBirth");
  });

  test("clock_target_ahead: a target the Clock has reached, a negative one included", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    for (const target of [S0, -1n]) {
      expectError((await openQuestion(w, clockKind(deadlineAt, target))).sent, "TargetAlreadyTouched");
    }
    const epoch = { ...clockKind(deadlineAt, E0), metric: EPOCH_SCHEDULE_SYSVAR };
    expectError((await openQuestion(w, epoch)).sent, "TargetAlreadyTouched");
  });

  test("clock_sysvar_owner: an account no sysvar program owns, then a sysvar that is neither", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    expectError(
      (await openQuestion(w, { ...clockKind(deadlineAt, S0 + 2_000_000n), metric: VOTE })).sent,
      "ReaderWrongOwner",
    );
    const rent = address("SysvarRent111111111111111111111111111111111");
    expectError(
      (await openQuestion(w, { ...clockKind(deadlineAt, S0 + 2_000_000n), metric: rent })).sent,
      "ReaderBadLayout",
    );
  });

  test("stake_share_possible_and_ahead: a share above 10,000 bps, and one at or below zero", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    expectError((await openQuestion(w, shareKind(deadlineAt, 10_001n))).sent, "AnswerImpossibleAtBirth");
    expectError((await openQuestion(w, shareKind(deadlineAt, 0n))).sent, "TargetAlreadyTouched");
    expectOk((await openQuestion(w, shareKind(deadlineAt, 10_000n))).sent);
    expectError((await openQuestion(w, { ...shareKind(deadlineAt, 300n), epoch: E0 })).sent, "EpochAlreadyStarted");
  });
});

describe("kinds 9 and 10: joins and the free paths", () => {
  test("a slot target and an epoch target lock joins at the target", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    const N = S0 + 2_000_000n;
    const slot = await openQuestion(w, clockKind(deadlineAt, N));
    const epoch = await openQuestion(w, { ...clockKind(deadlineAt, E0 + 2n), metric: EPOCH_SCHEDULE_SYSVAR });
    const amount = P.SOL;
    for (const o of [slot, epoch])
      expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount }));
    clockAt(w, { slot: N, epoch: E0 + 4n, unix: now(w.client) });
    expectError(await join(w, await fundedWallet(w), slot.campaign, { side: P.Side.No, amount }), "OutcomeKnowable");
    clockAt(w, { slot: firstSlot(E0 + 2n), epoch: E0 + 2n, unix: now(w.client) });
    expectError(await join(w, await fundedWallet(w), epoch.campaign, { side: P.Side.No, amount }), "OutcomeKnowable");
  });

  test("a one-day slot target 86,401 slots ahead locks joins two slots later, decided by the paces (F5)", async () => {
    const w = await questionsWorld();
    const t0 = now(w.client);
    const o = await openQuestion(w, clockKind(t0 + P.DAY, S0 + 86_401n));
    expectOk(o.sent);
    const amount = P.SOL;
    expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount }));
    // Two slots later in the same second, 86,399 slots in 86,400 s: certain even at 1,000 ms a slot.
    clockAt(w, { slot: S0 + 2n, epoch: E0, unix: t0 });
    expectError(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.No, amount }), "OutcomeKnowable");
  });

  test("the credit and house openings of kind 9 resolve like the paid one", async () => {
    const w = await questionsWorld();
    const t0 = now(w.client);
    const deadlineAt = t0 + WEEK;
    const N = S0 + 2_000_000n;
    for (const [i, path] of (["credit", "house"] as const).entries()) {
      const o = await openQuestion(w, clockKind(deadlineAt, N + BigInt(i), path));
      expectOk(o.sent);
      expect(readCampaign(w, o.campaign).origin).toBe(path === "credit" ? P.Origin.Credit : P.Origin.House);
      clockAt(w, { slot: N + BigInt(i), epoch: E0, unix: deadlineAt });
      expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: CLOCK_SYSVAR })]));
      expect(readCampaign(w, o.campaign).outcome).toBe(P.Outcome.Yes);
      clockAt(w, { slot: S0, epoch: E0, unix: t0 });
    }
  });
});

/**
 * Purpose: `validateOpenCampaign` against `user_open_campaign` on kinds 9 (`ClockAtLeast`) and 10 (`StakeShareAtLeast`),
 *          each case fed to both from the same LiteSVM world (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 3.4, 6.1 and
 *          12): the formats section unset, their public bits clear, the switch off; a Clock target at both paces to the
 *          slot, already reached (a negative one too), past a u64 and an epoch of u64::MAX (the two errors of an
 *          out-of-range target), an account no sysvar program owns and a sysvar that is neither; a share no vote
 *          account passes, at or below zero, the epoch already started or after the deadline; and, on devnet's 8,192-slot
 *          EpochSchedule sysvar, the compiled schedule counting and a Clock neither schedule places. An accepted opening's
 *          question marker is the SDK's key's (an SDK-built kind 10 opening was `PdaMismatch` before Sprint 46). Needs
 *          the SBF build (the devnet one). Filter: `bun test tests/ -t "kinds 9 and 10 in the opening mirror"`.
 * Version: 0.1.1 (Sprint 47's fix round, lane qp's shared commit: each public bit alone, so X0.9's two rows fail)
 * Sprint:  46 (lane qw); 47
 */
import { describe, expect, test } from "bun:test";
import { address, type Address } from "@solana/kit";

import type { BrotErrorName } from "../brot/errors";
import { defaultFormats } from "../brot/formats-kit";
import * as I from "../brot/instructions";
import { otherKind } from "../brot/opening";
import { version } from "../brot/p1-support";
import * as P from "../brot/program";
import { questionMarkerOf } from "../brot/question";
import {
  CLOCK_SYSVAR,
  clockAt,
  E0,
  EPOCH_SCHEDULE_SYSVAR,
  questionsWorld,
  S0,
  VOTE,
  type QuestionsWorld,
} from "../brot/questions-clock-kit";
import { expectOk, now, send, type World } from "../brot/setup";
import { expectParity } from "./open-parity";

const WEEK = 7n * P.DAY;
/** LiteSVM answers zero to both `sol_get_epoch_stake` reads. */
const STAKES = { voteStake: 0n, clusterStake: 0n };

/** Kind 9 on `metric` (the Clock sysvar counts slots, the EpochSchedule sysvar epochs), due in a week. */
const clock = (w: World, target: bigint, metric: Address = CLOCK_SYSVAR) =>
  [otherKind(P.ReaderKind.ClockAtLeast, target, { deadlineAt: now(w.client) + WEEK }), { metric }] as const;
/** Kind 10 on the captured vote account, measured in `epoch`, due in a week. */
const share = (w: World, target: bigint, epoch = E0 + 1n, metric: Address = VOTE) =>
  [otherKind(P.ReaderKind.StakeShareAtLeast, target, { deadlineAt: now(w.client) + WEEK, epoch }), { metric }] as const;

/** Both sides on one opening, signed against the config's current terms; an accepted one's marker is the kit's. */
async function both(w: QuestionsWorld, expected: BrotErrorName | "accepted", [over, slots]: ReturnType<typeof clock>) {
  const signed = { ...over, expectedParamsVersion: await version(w) };
  const { sdk, args } = await expectParity(w, w.creator, expected, signed, slots, STAKES);
  if (!sdk.ok) return;
  const asked = { kind: args.kind!, direction: P.Direction.Above, metric: slots.metric, target: args.target };
  expect(sdk.question).toBe(await questionMarkerOf({ ...asked, deadlineAt: args.deadlineAt, epoch: args.epoch! }));
}

describe("kinds 9 and 10 in the opening mirror", () => {
  test("the formats section unset, the public bits clear, the switch off: the same refusals", async () => {
    const unset = await questionsWorld({ formats: false });
    await both(unset, "FormatsSectionUnset", clock(unset, S0 + 2_000_000n));
    await both(unset, "FormatsSectionUnset", share(unset, 300n));
    const closed = await questionsWorld({ public: false });
    await both(closed, "SourceNotPublic", clock(closed, S0 + 2_000_000n));
    await both(closed, "SourceNotPublic", share(closed, 300n));
    const bits = { ...defaultFormats(), public_kinds: 1 << 9, public_sources: 1 << 4 };
    expectOk(await send(closed, [await I.setFormatsIx(closed.admin, bits)]));
    await both(closed, "accepted", clock(closed, S0 + 2_000_001n));
    await both(closed, "SourceNotPublic", share(closed, 301n));
    // Each public bit alone (Sprint 47's fix round, diff audit L-2): kind 10 public but VoteStake's source not, then
    // VoteStake's source public but kind 10 not.
    const kindOnly = { ...defaultFormats(), public_kinds: (1 << 9) | (1 << 10), public_sources: 1 << 4 };
    expectOk(await send(closed, [await I.setFormatsIx(closed.admin, kindOnly)]));
    await both(closed, "SourceNotPublic", share(closed, 302n));
    const sourceOnly = { ...defaultFormats(), public_kinds: 1 << 9, public_sources: (1 << 4) | (1 << 3) };
    expectOk(await send(closed, [await I.setFormatsIx(closed.admin, sourceOnly)]));
    await both(closed, "SourceNotPublic", share(closed, 303n));
  });

  test("a Clock target at both paces to the slot, reached, and out of range", async () => {
    const w = await questionsWorld();
    // A week is 604,800 s: at 1,000 ms a slot that many slots arrive at the deadline itself; at 200 ms, 3,024,000.
    await both(w, "AnswerCertainAtBirth", clock(w, S0 + 604_800n));
    await both(w, "accepted", clock(w, S0 + 604_801n));
    await both(w, "accepted", clock(w, S0 + 3_024_000n));
    await both(w, "AnswerImpossibleAtBirth", clock(w, S0 + 3_024_001n));
    for (const target of [S0, -1n]) await both(w, "TargetAlreadyTouched", clock(w, target));
    await both(w, "TargetAlreadyTouched", clock(w, E0, EPOCH_SCHEDULE_SYSVAR));
    await both(w, "accepted", clock(w, E0 + 2n, EPOCH_SCHEDULE_SYSVAR));
    // Out of range: a slot past a u64 no Clock reaches; an epoch of u64::MAX has no first slot that fits.
    await both(w, "AnswerImpossibleAtBirth", clock(w, 2n ** 64n));
    await both(w, "AnswerImpossibleAtBirth", clock(w, 2n ** 64n, EPOCH_SCHEDULE_SYSVAR));
    await both(w, "MathOverflow", clock(w, 2n ** 64n - 1n, EPOCH_SCHEDULE_SYSVAR));
  });

  test("the Clock's account: owned by the Sysvar program, then the Clock or the EpochSchedule at its size", async () => {
    const w = await questionsWorld();
    await both(w, "ReaderWrongOwner", clock(w, S0 + 2_000_000n, VOTE));
    await both(w, "ReaderBadLayout", clock(w, S0 + 2_000_000n, address("SysvarRent111111111111111111111111111111111")));
    await both(w, "ReaderWrongOwner", share(w, 300n, E0 + 1n, CLOCK_SYSVAR));
  });

  test("a share no vote account passes, at or below zero, and the measured epoch's rule", async () => {
    const w = await questionsWorld();
    await both(w, "AnswerImpossibleAtBirth", share(w, 10_001n));
    for (const target of [0n, -5n]) await both(w, "TargetAlreadyTouched", share(w, target));
    await both(w, "accepted", share(w, 10_000n));
    await both(w, "accepted", share(w, 1n));
    await both(w, "EpochAlreadyStarted", share(w, 300n, E0));
    await both(w, "EpochAfterDeadline", share(w, 300n, E0 + 10n));
  });

  test("devnet's EpochSchedule sysvar: the compiled schedule counts, and a Clock neither places is refused", async () => {
    const w = await questionsWorld();
    const schedule = w.client.svm.getEpochSchedule();
    schedule.slotsPerEpoch = 8_192n;
    schedule.leaderScheduleSlotOffset = 8_192n;
    w.client.svm.setEpochSchedule(schedule);
    await both(w, "accepted", clock(w, E0 + 2n, EPOCH_SCHEDULE_SYSVAR));
    await both(w, "accepted", share(w, 300n));
    await both(w, "AnswerImpossibleAtBirth", clock(w, 55_300n, EPOCH_SCHEDULE_SYSVAR));
    await both(w, "EpochAfterDeadline", share(w, 301n, 55_300n));
    clockAt(w, { slot: S0, epoch: 5n, unix: now(w.client) });
    await both(w, "ClockScheduleUnknown", clock(w, 7n, EPOCH_SCHEDULE_SYSVAR));
    await both(w, "ClockScheduleUnknown", share(w, 302n, 6n));
    await both(w, "accepted", clock(w, S0 + 2_000_002n));
  });
});

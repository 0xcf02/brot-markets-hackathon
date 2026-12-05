/**
 * Purpose: the two gates of Sprint 46's fix round, through the binary in LiteSVM (QUESTION-FORMATS-SPEC 1.0.2 sections
 *          3.4 and 12): `values_public` at a wallet's opening of kinds 9 and 10 (red team F2: a paid or credit opening
 *          needs the kind's bit and its source's, `SourceNotPublic` otherwise; the house opens without them), and the
 *          cluster's epoch schedule (FD 2026-11-23, D1): on devnet's EpochSchedule sysvar (8,192 slots an epoch) the
 *          compiled 432,000-slot schedule counts, so realistic epochs open and far ones are refused, and a Clock neither
 *          schedule places is refused (`ClockScheduleUnknown`). Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kinds 9 and 10's gates"`.
 * Version: 0.1.0
 * Sprint:  46 (the fix round)
 */
import { describe, test } from "bun:test";

import { defaultFormats } from "./formats-kit";
import * as I from "./instructions";
import * as P from "./program";
import {
  CLOCK_SYSVAR,
  clockAt,
  E0,
  EPOCH_SCHEDULE_SYSVAR,
  openQuestion,
  PUBLIC,
  questionsWorld,
  S0,
  VOTE,
  type Ask,
  type Path,
  type QuestionsWorld,
} from "./questions-clock-kit";
import { expectError, expectOk, now, send } from "./setup";

const WEEK = 7n * P.DAY;
let nextTarget = 0n;
/** Kind 9 on a slot or an epoch, kind 10 on epoch `E0 + 1`: each call a question of its own. */
const clockSlot = (path: Path): Ask => ({
  kind: P.ReaderKind.ClockAtLeast,
  metric: CLOCK_SYSVAR,
  target: S0 + 2_000_000n + nextTarget++,
  deadlineAt: 0n,
  path,
});
const share = (path: Path, epoch = E0 + 1n): Ask => ({
  kind: P.ReaderKind.StakeShareAtLeast,
  metric: VOTE,
  target: 300n + nextTarget++,
  deadlineAt: 0n,
  epoch,
  path,
});
const at = (w: QuestionsWorld, a: Ask) => ({ ...a, deadlineAt: now(w.client) + WEEK });
const sections = async (w: QuestionsWorld, bits: { public_kinds: number; public_sources: number }) =>
  expectOk(await send(w, [await I.setFormatsIx(w.admin, { ...defaultFormats(), ...bits })]));

describe("kinds 9 and 10's gates: values_public", () => {
  test("opening_public_kind: a paid or credit opening of a kind not public is refused, the house opens it", async () => {
    const w = await questionsWorld();
    await sections(w, { public_kinds: 0, public_sources: PUBLIC.public_sources });
    for (const path of ["paid", "credit"] as const) {
      expectError((await openQuestion(w, at(w, clockSlot(path)))).sent, "SourceNotPublic");
      expectError((await openQuestion(w, at(w, share(path)))).sent, "SourceNotPublic");
    }
    expectOk((await openQuestion(w, at(w, clockSlot("house")))).sent);
    expectOk((await openQuestion(w, at(w, share("house")))).sent);
  });

  test("opening_public_source: the kind public, its source not: refused to wallets, open to the house", async () => {
    const w = await questionsWorld();
    await sections(w, { public_kinds: PUBLIC.public_kinds, public_sources: 0 });
    for (const path of ["paid", "credit"] as const) {
      expectError((await openQuestion(w, at(w, clockSlot(path)))).sent, "SourceNotPublic");
      expectError((await openQuestion(w, at(w, share(path)))).sent, "SourceNotPublic");
    }
    expectOk((await openQuestion(w, at(w, share("house")))).sent);
    // The Clock's source alone: kind 9 opens for a wallet, kind 10 (the vote stake) does not.
    await sections(w, { public_kinds: PUBLIC.public_kinds, public_sources: 1 << 4 });
    expectOk((await openQuestion(w, at(w, clockSlot("paid")))).sent);
    expectError((await openQuestion(w, at(w, share("credit")))).sent, "SourceNotPublic");
  });
});

/** Devnet's EpochSchedule sysvar: 8,192 slots an epoch, which does not place the Clock's slot in its epoch. */
function devnetSysvar(w: QuestionsWorld) {
  const schedule = w.client.svm.getEpochSchedule();
  schedule.slotsPerEpoch = 8_192n;
  schedule.leaderScheduleSlotOffset = 8_192n;
  w.client.svm.setEpochSchedule(schedule);
}

describe("kinds 9 and 10's gates: the cluster's epoch schedule", () => {
  test("on devnet's sysvar the compiled schedule counts: realistic epochs open, far ones are refused", async () => {
    const w = await questionsWorld();
    devnetSysvar(w);
    const epoch = (target: bigint): Ask => ({ ...clockSlot("paid"), metric: EPOCH_SCHEDULE_SYSVAR, target });
    expectOk((await openQuestion(w, at(w, epoch(E0 + 2n)))).sent);
    expectOk((await openQuestion(w, at(w, share("paid")))).sent);
    // Red team F1's far epochs: 55,300 × 8,192 is 613,600 slots ahead, between both paces on 8,192 slots an epoch.
    expectError((await openQuestion(w, at(w, epoch(55_300n)))).sent, "AnswerImpossibleAtBirth");
    expectError((await openQuestion(w, at(w, share("paid", 55_300n)))).sent, "EpochAfterDeadline");
    expectOk((await openQuestion(w, at(w, clockSlot("paid")))).sent);
  });

  test("clock_schedule_known: a Clock neither schedule places is refused, a slot target still opens", async () => {
    const w = await questionsWorld();
    devnetSysvar(w);
    clockAt(w, { slot: S0, epoch: 5n, unix: now(w.client) });
    const epoch = { ...clockSlot("paid"), metric: EPOCH_SCHEDULE_SYSVAR, target: 7n };
    expectError((await openQuestion(w, at(w, epoch))).sent, "ClockScheduleUnknown");
    expectError((await openQuestion(w, at(w, share("paid", 6n)))).sent, "ClockScheduleUnknown");
    expectOk((await openQuestion(w, at(w, clockSlot("paid")))).sent);
  });
});

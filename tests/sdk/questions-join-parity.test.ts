/**
 * Purpose: `checkJoin` against `user_join_campaign` on kinds 9 and 10's join lock (QUESTION-FORMATS-SPEC 1.0.2 section
 *          3.4's table; red team F5), each case fed to both from the same LiteSVM world: a slot target and an epoch
 *          target at their target; a one-day target the paces decide two slots later; a stake share at its epoch's
 *          start; an epoch target on a sysvar schedule that places the Clock and differs from the compiled one (the
 *          SDK must count on the sysvar's, read from the metric account, as `sol_get_sysvar` does); and a Clock neither
 *          schedule places (`ClockScheduleUnknown`). Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "kinds 9 and 10 in the join mirror"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address, KeyPairSigner } from "@solana/kit";

import { checkJoin, decodeCampaign, decodeEntry, decodeGlobalConfig, errorName } from "@brot/sdk/read";

import type { BrotErrorName } from "../brot/errors";
import { join } from "../brot/flows";
import * as P from "../brot/program";
import {
  CLOCK_SYSVAR,
  clockAt,
  E0,
  EPOCH_SCHEDULE_SYSVAR,
  firstSlot,
  opened,
  questionsWorld,
  S0,
  VOTE,
  type QuestionsWorld,
} from "../brot/questions-clock-kit";
import { fundedWallet, now } from "../brot/setup";

const WEEK = 7n * P.DAY;
const raw = (w: QuestionsWorld, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};

/** A YES join of one SOL by a new baker, to both sides, expecting `expected`. */
async function parity(w: QuestionsWorld, campaign: Address, expected: BrotErrorName | "accepted") {
  const baker: KeyPairSigner = await fundedWallet(w);
  const c = decodeCampaign(raw(w, campaign)!);
  const clock = w.client.svm.getClock();
  const sdk = checkJoin({
    campaign: c,
    config: decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: null,
    metric: raw(w, c.metricAccount as Address)!,
    chain: { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch },
    side: P.Side.Yes,
    amount: P.SOL,
  });
  const sent = await join(w, baker, campaign, { side: P.Side.Yes, amount: P.SOL });
  const program = sent.ok ? "accepted" : (errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  expect({ program, sdk: sdk.ok ? "accepted" : sdk.refusal.errorName }).toEqual({ program: expected, sdk: expected });
  if (sdk.ok && sent.ok) {
    const entry = decodeEntry(raw(w, await P.entryPda(campaign, baker.address))!);
    expect(entry.amountYes).toBe(P.SOL);
  }
}

const clockAsk = (
  w: QuestionsWorld,
  target: bigint,
  metric: Address = CLOCK_SYSVAR,
  deadlineAt = now(w.client) + WEEK,
) => ({ kind: P.ReaderKind.ClockAtLeast, metric, target, deadlineAt }) as const;

describe("kinds 9 and 10 in the join mirror", () => {
  test("a slot target and an epoch target lock joins at the target", async () => {
    const w = await questionsWorld();
    const N = S0 + 2_000_000n;
    const slot = await opened(w, clockAsk(w, N));
    const epoch = await opened(w, clockAsk(w, E0 + 2n, EPOCH_SCHEDULE_SYSVAR));
    for (const o of [slot, epoch]) await parity(w, o.campaign, "accepted");
    // 700,000 slots short in the week left: neither certain at 1,000 ms a slot nor impossible at 200 ms, so open.
    clockAt(w, { slot: N - 700_000n, epoch: E0 + 3n, unix: now(w.client) });
    await parity(w, slot.campaign, "accepted");
    clockAt(w, { slot: N, epoch: E0 + 4n, unix: now(w.client) });
    await parity(w, slot.campaign, "OutcomeKnowable");
    clockAt(w, { slot: firstSlot(E0 + 2n), epoch: E0 + 2n, unix: now(w.client) });
    await parity(w, epoch.campaign, "OutcomeKnowable");
  });

  test("a one-day target 86,401 slots ahead: open at birth, decided by the paces two slots later", async () => {
    const w = await questionsWorld();
    const t0 = now(w.client);
    const o = await opened(w, clockAsk(w, S0 + 86_401n, CLOCK_SYSVAR, t0 + P.DAY));
    await parity(w, o.campaign, "accepted");
    clockAt(w, { slot: S0 + 2n, epoch: E0, unix: t0 });
    await parity(w, o.campaign, "OutcomeKnowable");
  });

  test("a stake share locks joins at its epoch's start", async () => {
    const w = await questionsWorld();
    const ask = { kind: P.ReaderKind.StakeShareAtLeast, metric: VOTE, target: 300n, epoch: E0 + 1n };
    const o = await opened(w, { ...ask, deadlineAt: now(w.client) + WEEK });
    await parity(w, o.campaign, "accepted");
    clockAt(w, { slot: firstSlot(E0 + 1n) - 1n, epoch: E0, unix: now(w.client) });
    await parity(w, o.campaign, "accepted");
    clockAt(w, { slot: firstSlot(E0 + 1n), epoch: E0 + 1n, unix: now(w.client) });
    await parity(w, o.campaign, "OutcomeKnowable");
  });

  test("an epoch target counts on the sysvar's schedule when it places the Clock, else fails closed", async () => {
    const w = await questionsWorld();
    // The sysvar 50,000 slots off the compiled schedule, still placing the Clock: E0 + 2 starts 814,000 slots ahead
    // on it and 764,000 on the compiled one, so a deadline 790,000 s away is open on the first and certain on the second.
    const schedule = w.client.svm.getEpochSchedule();
    schedule.firstNormalSlot = 50_000n;
    w.client.svm.setEpochSchedule(schedule);
    const o = await opened(w, clockAsk(w, E0 + 2n, EPOCH_SCHEDULE_SYSVAR, now(w.client) + 790_000n));
    await parity(w, o.campaign, "accepted");
    clockAt(w, { slot: S0, epoch: 5n, unix: now(w.client) });
    await parity(w, o.campaign, "ClockScheduleUnknown");
  });
});

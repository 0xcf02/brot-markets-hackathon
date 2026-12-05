/**
 * Purpose: the join of Sprint 51's formats in the SDK against the binary (QUESTION-FORMATS-SPEC 1.0.6 sections 3.4, 6.8 and 6.9):
 *          `checkPotJoin`'s verdict on a join to a race on absolute prices (the subjects' own accounts, the buffer around each
 *          target, the lock a touch makes), to a race on percent targets (no join before every baseline is recorded) and to F9 on the
 *          Clock (the lock at its slot, by the Clock alone), each fed to both from the same LiteSVM world: the SDK's refusal against
 *          the program's, error for error. Needs the SBF build. Filter: `bun test tests/ -t "the new formats' join in the SDK"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format } from "@brot/sdk/read";

import * as P from "../brot/program";
import { onGrid } from "../brot/questions-cake-kit";
import { clockAt, E0, S0 } from "../brot/questions-clock-kit";
import { joinPot } from "../brot/questions-pot-flow";
import { installLive, raceAsk, sponsoredOf, touch, E8, type Feed } from "../brot/questions-new-kit";
import { ask, FIXTURE, openPot, potWorld, readPot, type PotAt } from "../brot/questions-pot-kit";
import { setMainnetEpochSchedule } from "../brot/readers";
import { fundedWallet, now, setPriceAccount, setTime } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

const FORMATS = (1 << Format.MultipleChoice) | (1 << Format.Race) | (1 << Format.When);
const FEEDS: Feed[] = ["BTC", "SOL"];
const TARGETS = [100_000n * E8, 140n * E8];

/** The SDK's verdict on a join of `amount` to `answer`, then the program's, with the accounts the join passes. */
async function both(w: UsdcWorld, at: PotAt, baker: Awaited<ReturnType<typeof fundedWallet>>, live: Address[]) {
  const clock = w.client.svm.getClock();
  const potRaw = raw(w, at.pot)!;
  const cakeRaw = raw(w, at.cake)!;
  const cake = R.viewCake(cakeRaw);
  const expected = await R.raceJoinAccounts(cake);
  const config = R.decodeGlobalConfig(raw(w, await P.configPda())!);
  const sdk = R.checkPotJoin({
    pot: R.decodePot(potRaw),
    potAddress: at.pot,
    cakeAddress: at.cake,
    cake,
    config,
    entry: null,
    now: clock.unixTimestamp,
    epoch: clock.epoch,
    slot: clock.slot,
    lives: live.map((a) => raw(w, a)),
    expectedLives: expected,
    baker: baker.address,
    answer: 0,
    amount: P.SOL,
  });
  const sent = await joinPot(w, baker, at, 0, P.SOL, { live });
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk: sdk.ok ? "accepted" : sdk.refusal.errorName, program };
}

async function raceWorld(percent = false) {
  const w = await potWorld({ formats: FORMATS });
  const live = await installLive(w, FEEDS);
  const a = raceAsk(ask(w).deadlineAt, {
    feeds: FEEDS,
    targets: percent ? [1_000n, 1_000n] : TARGETS,
    percent,
  });
  const at = await openPot(w, a, "paid", percent ? {} : { extra: live });
  if (!at.sent.ok) throw new Error(`the race did not open: ${at.sent.error}`);
  return { w, at, live, opens: BigInt(readPot(w, at.pot).opens_at as bigint) };
}

describe("the new formats' join in the SDK", () => {
  test("a race on absolute prices: the accounts, the buffer, and the lock a touch makes", async () => {
    const { w, at, live, opens } = await raceWorld();
    const baker = await fundedWallet(w, 100n);
    expect(await both(w, at, baker, live)).toEqual({ sdk: "accepted", program: "accepted" });
    expect(await both(w, at, baker, [live[0]!, live[0]!])).toEqual({
      sdk: "MetricAccountMismatch",
      program: "MetricAccountMismatch",
    });
    // SOL at US$139.5 is within 1% of its US$140 target: refused; at US$130 it is clear.
    await installLive(w, ["SOL"], { SOL: 139n * E8 + 50_000_000n });
    expect(await both(w, at, baker, live)).toEqual({ sdk: "JoinBufferRefused", program: "JoinBufferRefused" });
    await installLive(w, ["SOL"], { SOL: 130n * E8 });
    expect(await both(w, at, baker, live)).toEqual({ sdk: "accepted", program: "accepted" });
    // A feed that changed its scale since the opening recorded it (`PriceExponentChanged`, Sprint 52's carried parity): both refuse a
    // join at either side of the recorded exponent, and both accept it again at the recorded one.
    const [sol, clock0] = [await sponsoredOf("SOL"), w.client.svm.getClock()];
    const fresh = { publishTime: clock0.unixTimestamp - 5n, postedSlot: clock0.slot };
    for (const exponent of [-7, -9]) {
      setPriceAccount(w.client, sol, FIXTURE.SOL, { ...fresh, exponent });
      expect(await both(w, at, baker, live)).toEqual({
        sdk: "PriceExponentChanged",
        program: "PriceExponentChanged",
      });
    }
    await installLive(w, ["SOL"], { SOL: 130n * E8 });
    expect(await both(w, at, baker, live)).toEqual({ sdk: "accepted", program: "accepted" });
    // A price that is no longer fresh.
    const clock = w.client.svm.getClock();
    await installLive(w, ["SOL"]);
    setTime(w.client, clock.unixTimestamp + 100_000n);
    // Both say what it is (a price too old to join on), not only that they agree.
    expect(await both(w, at, baker, live)).toEqual({ sdk: "JoinPriceStale", program: "JoinPriceStale" });
    // A touch locks the pot (the Cake's `info_at`), whatever the price.
    setTime(w.client, clock.unixTimestamp);
    await installLive(w, ["SOL"]);
    setTime(w.client, opens + 900n);
    expect((await touch(w, at, 1, "SOL", opens + 600n, 141n * E8)).ok).toBe(true);
    expect(await both(w, at, baker, live)).toEqual({ sdk: "PotLocked", program: "PotLocked" });
  });

  test("a race on percent targets takes no join until every baseline is recorded", async () => {
    const { w, at, live } = await raceWorld(true);
    const baker = await fundedWallet(w, 100n);
    expect(await both(w, at, baker, live)).toEqual({ sdk: "BaselineNotRecorded", program: "BaselineNotRecorded" });
  });

  test("F9 on the Clock locks when the Clock reaches its slot, by the Clock alone", async () => {
    const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
    setMainnetEpochSchedule(w.client);
    const t = now(w.client);
    const s0 = t - 40_000n;
    clockAt(w, { slot: S0, epoch: E0, unix: t, start: s0 });
    const slot = S0 + 300_000n;
    const when = ask(w, {
      clock: true,
      format: Format.When,
      answerCount: 3,
      values: [t + 86_400n, 0n, 0n, 0n, 0n, 0n, 0n, slot],
      marks: [{ field: 0 }],
      deadlineAt: onGrid(t + 3n * 86_400n),
    });
    const at = await openPot(w, when);
    if (!at.sent.ok) throw new Error(`F9 did not open: ${at.sent.error}`);
    const baker = await fundedWallet(w, 100n);
    expect(await both(w, at, baker, [])).toEqual({ sdk: "accepted", program: "accepted" });
    clockAt(w, { slot: slot - 1n, epoch: E0, unix: t + 60n, start: s0 });
    expect(await both(w, at, baker, [])).toEqual({ sdk: "accepted", program: "accepted" });
    clockAt(w, { slot, epoch: E0, unix: t + 61n, start: s0 });
    expect(await both(w, at, baker, [])).toEqual({ sdk: "PotLocked", program: "PotLocked" });
  });
});

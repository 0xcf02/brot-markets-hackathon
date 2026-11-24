/**
 * Purpose: the SDK's builders and A-3 preparations on kinds 9 and 10 against the program's state (LiteSVM behind a local
 *          RPC endpoint; QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 5.3 and 6.1): an opening of each kind prepared,
 *          summarised in words that name what the Clock counts or the share in bps (trusted), simulated and landed with
 *          the SDK's own question marker; kind 10's key without the deadline, so the same validator, target and epoch
 *          at another deadline is `DuplicateQuestion`; kind 10 stopped before anything is built without both stakes;
 *          the credit and house builders' openings of both kinds landing as built; joins prepared while open and
 *          stopped at the check once the lock holds. Needs the SBF build. Filter: `bun test tests/ -t "kinds 9 and 10
 *          through the SDK"`.
 * Version: 0.1.0
 * Sprint:  46 (lane qw)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createSolanaRpc, signTransactionMessageWithSigners, type Address } from "@solana/kit";

import { Currency, ReaderKind, Side } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildOpenWithCredit, prepareJoin, prepareOpenCampaign } from "@brot/sdk/tx";

import { newId, readCampaign } from "../brot/flows";
import { version } from "../brot/p1-support";
import * as P from "../brot/program";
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
import { expectOk, now, send } from "../brot/setup";
import { startFakeRpc, type FakeRpc } from "./fake-rpc";
import { ready } from "./prepared";

let rpc: FakeRpc | null = null;
afterEach(() => rpc?.close());

const WEEK = 7n * P.DAY;
const STAKES = { voteStake: 0n, clusterStake: 0n };

function prepare(w: QuestionsWorld, kind: ReaderKind, metric: Address, target: bigint, more = {}, stakes = STAKES) {
  const choice = { kind, target, deadlineAt: now(w.client) + WEEK, metricAccount: metric, tier: P.Tier.Loaf, ...more };
  return prepareOpenCampaign({ rpc: createSolanaRpc(rpc!.url), creator: w.creator, choice, ...stakes });
}

async function land(w: QuestionsWorld, prepared: Awaited<ReturnType<typeof prepare>>) {
  const done = ready(prepared);
  w.client.svm.sendTransaction(await signTransactionMessageWithSigners(done.message));
  return { done, campaign: await P.campaignPda(done.id) };
}

const joinOf = (w: QuestionsWorld, campaign: Address) =>
  prepareJoin({ rpc: createSolanaRpc(rpc!.url), baker: w.baker, campaign, side: Side.Yes, amount: P.SOL });

describe("kinds 9 and 10 through the SDK", () => {
  test("a Clock opening on a slot and on an epoch: prepared, said, simulated, landed; joins until the lock", async () => {
    const w = await questionsWorld();
    rpc = startFakeRpc(w);
    const N = S0 + 2_000_000n;
    const slot = await land(w, await prepare(w, ReaderKind.ClockAtLeast, CLOCK_SYSVAR, N));
    expect(slot.done.summary.trusted).toBe(true);
    expect(slot.done.summary.lines.join(" ")).toContain(`ClockAtLeast: YES if the cluster's Clock reaches slot ${N}`);
    expect(readCampaign(w, slot.campaign)).toMatchObject({ kind: ReaderKind.ClockAtLeast, target: N });
    const epoch = await land(w, await prepare(w, ReaderKind.ClockAtLeast, EPOCH_SCHEDULE_SYSVAR, E0 + 2n));
    expect(epoch.done.summary.lines.join(" ")).toContain(`reaches the start of epoch ${E0 + 2n} by the deadline`);
    for (const o of [slot, epoch]) expect(ready(await joinOf(w, o.campaign)).simulation.ok).toBe(true);
    clockAt(w, { slot: N, epoch: E0 + 4n, unix: now(w.client) });
    for (const o of [slot, epoch]) {
      const locked = await joinOf(w, o.campaign);
      expect(locked.ok || locked.stage !== "check" ? null : locked.check.refusal.errorName).toBe("OutcomeKnowable");
    }
  });

  test("a stake-share opening: its stakes asked for, its key without the deadline, joins until its epoch", async () => {
    const w = await questionsWorld();
    rpc = startFakeRpc(w);
    const epoch = E0 + 1n;
    await expect(prepare(w, ReaderKind.StakeShareAtLeast, VOTE, 300n, { epoch }, {} as typeof STAKES)).rejects.toThrow(
      RangeError,
    );
    const share = await land(w, await prepare(w, ReaderKind.StakeShareAtLeast, VOTE, 300n, { epoch }));
    const words = `StakeShareAtLeast of vote account ${VOTE}: YES if its share of the cluster's stake in epoch ${epoch} is at least 300 bps`;
    expect(share.done.summary.lines.join(" ")).toContain(words);
    // The same question at another deadline: the program and the SDK find the same marker.
    const again = await prepare(w, ReaderKind.StakeShareAtLeast, VOTE, 300n, {
      epoch,
      deadlineAt: now(w.client) + 8n * P.DAY,
    });
    expect(again.ok || again.stage !== "check" ? null : again.check.refusal.errorName).toBe("DuplicateQuestion");
    expect(ready(await joinOf(w, share.campaign)).simulation.ok).toBe(true);
    clockAt(w, { slot: (E0 + 1n) * 432_000n, epoch, unix: now(w.client) });
    const locked = await joinOf(w, share.campaign);
    expect(locked.ok || locked.stage !== "check" ? null : locked.check.refusal.errorName).toBe("OutcomeKnowable");
  });

  test("the credit and house builders' openings of both kinds land as built, the SDK's marker included", async () => {
    const w = await questionsWorld();
    const deadlineAt = now(w.client) + WEEK;
    const base = { direction: P.Direction.Above, feedId: new Uint8Array(32), deadlineAt, currency: Currency.Sol };
    const asks = [
      { kind: ReaderKind.ClockAtLeast, metric: CLOCK_SYSVAR, target: S0 + 2_100_000n, epoch: 0n },
      { kind: ReaderKind.StakeShareAtLeast, metric: VOTE, target: 400n, epoch: E0 + 1n },
    ];
    for (const a of asks) {
      const args = { ...base, id: newId(), kind: a.kind, target: a.target, epoch: a.epoch };
      const signed = { ...args, expectedParamsVersion: await version(w) };
      const credit = await buildOpenWithCredit({
        creator: w.kol,
        args: { ...signed, tier: P.Tier.Loaf },
        metricAccount: a.metric,
      });
      expectOk(await send(w, [credit]));
      const house = { ...signed, id: newId(), target: a.target + 1n };
      expectOk(
        await send(w, [await buildHouseOpenCampaign({ opener: w.opener, args: house, metricAccount: a.metric })]),
      );
      expect(readCampaign(w, await P.campaignPda(house.id)).origin).toBe(P.Origin.House);
    }
  });
});

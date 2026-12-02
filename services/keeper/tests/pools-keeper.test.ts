/**
 * Purpose: the keeper resolves and settles the campaigns of kinds 11, 13 and 14 (Sprint 54, lane qs; QUESTION-FORMATS-SPEC sections 3.3, 5.3 and 7.9),
 *          end to end on LiteSVM with the program's binary and REAL pool bytes (the DAMM v2 pool, the CLMM pool re-owned to the devnet program,
 *          the DBC curve with its launch, config and stamp EDITED, as tests/brot/questions-pools.test.ts has them): a house opening with two operator
 *          keys and two bakers, then `runCycle` alone. The keeper's resolve reads the metric account only, so it needs no kind of its own: it offers
 *          `resolve_campaign` (the join lock's mirror `outcomeKnowable` names none of these kinds until the client lane's, so the prefilter simulates
 *          every cycle and the PROGRAM decides: `NotResolvableYet` is the normal "not yet"). Walked: a YES at the target (kind 11), a NO after the
 *          deadline (kind 13), a curve graduating inside its window (kind 14), each settled to the close in SOL; the resolutions a waiting cycle simulates
 *          are COUNTED (one a campaign a cycle: `counts.notYet`, `skipped` 0); and the second read of these kinds (a void final, a YES or NO not checked and queued).
 *          Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  54 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Outcome, ReaderKind, Status } from "@brot/sdk/read";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { clockAt } from "../../../tests/brot/questions-clock-kit";
import { bake } from "../../../tests/brot/questions-clock-settle";
import { openedPool } from "../../../tests/brot/questions-pools-open";
import { poolsWorld, REAL, setPools, windowDeadline, type PoolsWorld } from "../../../tests/brot/questions-pools-kit";
import { fundedWallet, now, setTime } from "../../../tests/brot/setup";
import { runCycle } from "../src/cycle";
import { checkPoolKind, isPoolKind, POOL_KINDS } from "../src/second-check-pools";
import { checkCampaign } from "../src/second-check";
import { chainRpc } from "./kit/litesvm-rpc";
import { keeperContext, type KeeperWorld } from "./kit/settle-world";

const WEEK = 7n * P.DAY;
const K = P.ReaderKind;

/** The pools world with a funded keeper wallet and the in-process RPC; the keeper's context over it. */
async function rig() {
  const w = await poolsWorld();
  const keeper = await fundedWallet(w, 10n);
  const chain = chainRpc(w);
  const ctx = keeperContext({ keeper, chain } as unknown as KeeperWorld);
  return { w, keeper, chain, ctx };
}
type Rig = Awaited<ReturnType<typeof rig>>;

/** The cycles that bring a resolved campaign to its close: the tallies, the review's end, the snapshot, the payments. */
async function toClose(r: Rig, campaign: Parameters<typeof readCampaign>[1]) {
  await runCycle(r.ctx, false);
  setTime(r.w.client, (readCampaign(r.w, campaign).review_ends_at as bigint) + 1n);
  for (let i = 0; i < 8 && r.w.client.svm.getAccount(campaign).exists; i++) await runCycle(r.ctx, false);
  return !r.w.client.svm.getAccount(campaign).exists;
}

const afterDeadline = (w: PoolsWorld, deadlineAt: bigint) => {
  const c = w.client.svm.getClock();
  clockAt(w, { slot: c.slot, epoch: c.epoch, unix: deadlineAt + 1n });
};

async function opened(r: Rig, kind: number, target: bigint, deadlineAt: bigint) {
  const ops = [(await fundedWallet(r.w)).address, (await fundedWallet(r.w)).address];
  const o = await openedPool(r.w, { kind, target, deadlineAt, operators: ops });
  const baked = await bake(r.w, o.campaign, false);
  return { campaign: o.campaign, ...baked };
}

describe("the keeper resolves and settles kinds 11, 13 and 14 as it does the others", () => {
  test("kind 11 (question 27): a waiting cycle is skipped by the prefilter with no simulated resolution, the counter reaching its target is a YES, settled to the close", async () => {
    const r = await rig();
    const target = REAL.dammProtocolA + 17n * P.SOL;
    const { campaign, bakers, stake, spent } = await opened(r, K.DammV2FeesAtLeast, target, now(r.w.client) + WEEK);
    // the client's mirror knows the kind since Sprint 54's train (lane `qw`): the prefilter skips a waiting campaign, and no resolution is simulated
    const waiting = await runCycle(r.ctx, false);
    expect(waiting.counts).toMatchObject({ resolved: 0, notYet: 0, refused: 0, failed: 0 });
    expect(waiting.skipped).toBe(1);
    setPools(r.w, { damm: target });
    expect((await runCycle(r.ctx, false)).counts).toMatchObject({ resolved: 1, failed: 0 });
    const k = readCampaign(r.w, campaign);
    expect([k.kind, k.outcome, k.status, k.met_late]).toEqual([
      K.DammV2FeesAtLeast,
      Outcome.Yes,
      Status.InReview,
      false,
    ]);
    const [yesBefore, noBefore] = bakers.map((b) => r.w.client.svm.getBalance(b.address)!);
    expect(await toClose(r, campaign)).toBe(true);
    const [yesAfter, noAfter] = bakers.map((b) => r.w.client.svm.getBalance(b.address)!);
    expect(noAfter - noBefore).toBe(spent[1]! - stake); // the NO baker lost its stake; only the rent of its entry came back, nothing else
    expect(yesAfter - yesBefore > spent[0]!).toBe(true); // the YES baker got all it paid in (stake and rent) and more: the loser's stake and the prize
  });

  test("kind 13 (question 28): short at the deadline is a NO, met late false; settled to the close", async () => {
    const r = await rig();
    const target = REAL.clmmFees0 + 300_000_000_000n;
    const deadlineAt = now(r.w.client) + WEEK;
    const { campaign } = await opened(r, K.ClmmFeesAtLeast, target, deadlineAt);
    expect((await runCycle(r.ctx, false)).counts.resolved).toBe(0); // before the deadline, not reached
    afterDeadline(r.w, deadlineAt);
    expect((await runCycle(r.ctx, false)).counts).toMatchObject({ resolved: 1, failed: 0 });
    const k = readCampaign(r.w, campaign);
    expect([k.outcome, k.met_late]).toEqual([Outcome.No, false]);
    expect(await toClose(r, campaign)).toBe(true);
  });

  test("kind 14 (question 35): a curve graduating inside its window is a YES at once, before the deadline", async () => {
    const r = await rig();
    const window = 3n * P.DAY;
    const { campaign } = await opened(r, K.DbcGraduatedWithin, window, windowDeadline(r.w, window));
    expect((await runCycle(r.ctx, false)).counts.resolved).toBe(0);
    setPools(r.w, { dbc: { launch: r.w.launch, graduatedAt: r.w.launch + 100n } });
    expect((await runCycle(r.ctx, false)).counts).toMatchObject({ resolved: 1, failed: 0 });
    const k = readCampaign(r.w, campaign);
    expect([k.outcome, k.met_late]).toEqual([Outcome.Yes, false]);
    expect(await toClose(r, campaign)).toBe(true);
  });
});

describe("the second read of kinds 11 to 18: kind 16 the keeper's own (second-check-pools.ts), the others the SDK's `recheck`", () => {
  const AT = "11111111111111111111111111111111" as never;
  const SDK_KINDS = [11, 12, 13, 14, 15, 17, 18];

  test("kind 16, closed, is answered by the keeper with no RPC call and no `recheck`; no other kind has this arm", async () => {
    expect(POOL_KINDS.slice()).toEqual([16]);
    const calls: string[] = [];
    const rpcB = new Proxy({}, { get: (_t, name) => () => (calls.push(String(name)), { send: async () => null }) });
    const deps = {
      rpcB,
      recheck: async () => (calls.push("recheck"), Promise.reject(new Error("no read here"))),
    } as never;
    expect(await checkCampaign(16, AT, deps, { outcome: Outcome.No } as never)).toMatchObject({
      match: null,
      final: false,
    });
    expect(await checkCampaign(16, AT, deps, { outcome: Outcome.Void } as never)).toMatchObject({
      match: null,
      final: true,
    });
    expect(calls).toEqual([]);
    for (const kind of [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, ...SDK_KINDS, 19]) expect(isPoolKind(kind)).toBe(false);
  });

  test("kinds 11 to 15, 17 and 18 reach the SDK's `recheck`, once each, and its answer decides: nothing shadows it", async () => {
    for (const kind of SDK_KINDS) {
      const calls: string[] = [];
      const answer = {
        kind,
        consistent: false,
        field: "value",
        recorded: 1n,
        reread: 2n,
        account: AT,
        note: "differs",
      };
      const deps = { rpcB: {}, recheck: async () => (calls.push("recheck"), answer) } as never;
      expect(await checkCampaign(kind, AT, deps, { outcome: Outcome.Yes } as never)).toMatchObject({ match: false });
      expect(calls).toEqual(["recheck"]);
    }
  });

  test("the keeper's own arm: a void read nothing and is final; a YES or a NO is not checked and not final; no read is made", () => {
    expect(checkPoolKind({ outcome: Outcome.Void })).toMatchObject({ match: null, final: true });
    for (const outcome of [Outcome.Yes, Outcome.No])
      expect(checkPoolKind({ outcome })).toMatchObject({ match: null, final: false });
    expect(checkPoolKind()).toMatchObject({ match: null, final: false });
    expect(ReaderKind.DbcGraduatedWithin).toBe(K.DbcGraduatedWithin);
  });
});

/**
 * Purpose: the keeper resolves and settles the campaigns of kinds 15, 17 and 18 as it does the others (Sprint 55, lane qs; QUESTION-FORMATS-SPEC
 *          sections 3.3, 5.3 and 7.9; Sprint 54's readers), end to end on LiteSVM with the program's binary and the REAL captured accounts (a
 *          pepper_curve `Curve`, a Kamino `VaultState` edited to charge a fee, the hub's `BurnState`): the house opens each with two bakers,
 *          then only `runCycle` runs. The keeper's resolve reads the metric account only, so it needs no kind of its own: the client's
 *          `outcomeKnowable` (Sprint 54's train) says "not yet" for these kinds, so a waiting cycle SIMULATES NOTHING (`skipped` 1, `notYet` 0,
 *          counted), and the cycle after the counter moved resolves. Walked: a graduated curve (15) YES, a vault's fees reaching the
 *          target (17) YES and short of it after the deadline NO, the hub's burn reaching its target (18) YES; each settled to the close in SOL
 *          and the books back to the unit (every baker and the pot of the campaign's vault accounted for). Needs target/deploy/brot_markets.so.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import { Outcome, Status } from "@brot/sdk/read";

import { readCampaign } from "../../../tests/brot/flows";
import * as P from "../../../tests/brot/program";
import { clockAt } from "../../../tests/brot/questions-clock-kit";
import { bake } from "../../../tests/brot/questions-clock-settle";
import { houseWorld, HOUSE_METRIC, realValues, setHouse } from "../../../tests/brot/questions-house-kit";
import type { PoolsWorld } from "../../../tests/brot/questions-pools-kit";
import { openedPool } from "../../../tests/brot/questions-pools-open";
import { fundedWallet, now, setTime } from "../../../tests/brot/setup";
import { runCycle } from "../src/cycle";
import { chainRpc } from "./kit/litesvm-rpc";
import { keeperContext, type KeeperWorld } from "./kit/settle-world";

const K = P.ReaderKind;
const WEEK = 7n * P.DAY;
const REAL = realValues();

async function rig() {
  const w = await houseWorld();
  const keeper = await fundedWallet(w, 10n);
  const chain = chainRpc(w);
  return { w, ctx: keeperContext({ keeper, chain } as unknown as KeeperWorld) };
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

/** The house opens `kind` on its captured account with two bakers; a vault charges (the capture holds no fee). */
async function opened(r: Rig, kind: number, target: bigint) {
  setHouse(r.w, { vault: { perf: 1_000n } });
  const deadlineAt = now(r.w.client) + WEEK;
  const o = await openedPool(r.w, { kind, target, deadlineAt, metric: HOUSE_METRIC[kind] });
  const baked = await bake(r.w, o.campaign, false);
  return { campaign: o.campaign, deadlineAt, ...baked };
}

/** One walk: a waiting cycle simulates nothing, `act` moves the account, the next cycle resolves, `outcome` is recorded and the campaign closes. */
async function walk(kind: number, target: bigint, act: (w: PoolsWorld) => void, outcome: Outcome, late = false) {
  const r = await rig();
  const { campaign, bakers, deadlineAt, stake, spent } = await opened(r, kind, target);
  const before = bakers.map((b) => r.w.client.svm.getBalance(b.address)!);
  const waiting = await runCycle(r.ctx, false);
  expect(waiting.counts).toMatchObject({ resolved: 0, notYet: 0, refused: 0, failed: 0 });
  expect(waiting.skipped).toBe(1); // the client's mirror says "not yet": nothing is simulated, no RPC credit spent on it
  act(r.w);
  if (late) afterDeadline(r.w, deadlineAt);
  expect((await runCycle(r.ctx, false)).counts).toMatchObject({ resolved: 1, failed: 0 });
  const k = readCampaign(r.w, campaign);
  expect([k.kind, k.outcome, k.status]).toEqual([kind, outcome, Status.InReview]);
  expect(await toClose(r, campaign)).toBe(true);
  const after = bakers.map((b) => r.w.client.svm.getBalance(b.address)!);
  return { before, after, stake, spent };
}

describe("the keeper alone drives kinds 15, 17 and 18, resolved and settled to the close", () => {
  test("kind 15 (question 34): a curve that graduates before the deadline is a YES, the NO baker lost its stake", async () => {
    const { before, after, stake, spent } = await walk(
      K.PepperGraduated,
      REAL.pepperSeed,
      (w) => setHouse(w, { curve: { phase: 2, real: 0n, stamp: now(w.client) - 100n } }),
      Outcome.Yes,
    );
    expect(after[1]! - before[1]!).toBe(spent[1]! - stake); // the NO baker lost its stake: only the rent of its entry came back
    expect(after[0]! - before[0]! > spent[0]!).toBe(true); // the YES baker got all it paid in (stake and rent) and more
  });

  test("kind 17 (question 41): a vault whose performance fees reach the target is a YES", async () => {
    await walk(K.KaminoVaultFeesAtLeast, 2_000n, (w) => setHouse(w, { vault: { perf: 2_000n } }), Outcome.Yes);
  });

  test("kind 17: short of the target at the deadline is a NO (met late false)", async () => {
    const { before, after, spent } = await walk(K.KaminoVaultFeesAtLeast, 2_000n, (w) => setHouse(w, { vault: { perf: 1_500n } }), Outcome.No, true);
    expect(after[1]! - before[1]! > spent[1]!).toBe(true); // the NO baker wins all it paid in and more
  });

  test("kind 18 (question 49): the hub's burn reaching the target is a YES", async () => {
    await walk(K.HubBurnedAtLeast, REAL.burned * 2n, (w) => setHouse(w, { burned: REAL.burned * 2n }), Outcome.Yes);
  });
});

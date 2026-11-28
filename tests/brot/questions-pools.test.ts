/**
 * Purpose: kinds 11 to 14 through the binary in LiteSVM (QUESTION-FORMATS-SPEC sections 3.3, 5.3, 6.1, 7.9 and 12;
 *          questions 26, 27, 28, 31 and 35, Sprint 53), in SOL and in USDC: opened by the house with two operator keys,
 *          joined on both sides, resolved YES (the counter reaches its target, or the curve graduates inside its window),
 *          NO (it does not, or the curve graduates after the window) and voided when the pool is gone, then settled to the
 *          close. Kinds 11 and 13 run on REAL mainnet bytes (a DAMM v2 pool; Raydium's CLMM pool re-owned to the devnet
 *          program), kind 14 on REAL DBC bytes with two fields edited, kind 12 on a SYNTHETIC pool (no account of
 *          Meteora's older AMM is in the fixtures). And what each opening refuses: a wallet without the public bits
 *          (`SourceNotPublic`), a source whose floor is zero (`SubjectBelowFloor`), the section unset, each reader's rows.
 *          Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "kinds 11 to 14"`.
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import * as P from "./program";
import { clockAt } from "./questions-clock-kit";
import { bake } from "./questions-clock-settle";
import {
  CLMM_POOL,
  DAMM_POOL,
  DBC_CONFIG,
  METRIC,
  openedPool,
  openPool,
  poolsWorld,
  REAL,
  setPools,
  type PoolsWorld,
} from "./questions-pools-kit";
import { settleHouse } from "./questions-pools-settle";
import { setFixture } from "./readers";
import { expectError, expectOk, fundedWallet, now, send } from "./setup";

const WEEK = 7n * P.DAY;
const { Yes, No, Void } = P.Outcome;
const K = P.ReaderKind;
const GAP = 10_000_000_000n;

/** One kind's question: its target, how its pool reaches it, and the scenarios' outcomes. */
type Case = { name: string; kind: number; target: bigint; reach: (w: PoolsWorld) => void };
const w14 = (w: PoolsWorld, graduatedAt: bigint) => setPools(w, { dbc: { launch: w.launch, graduatedAt } });
const cases: Case[] = [
  {
    name: "question 27: the house pool earns 17 SOL in fees from its opening (kind 11)",
    kind: K.DammV2FeesAtLeast,
    target: REAL.dammProtocolA + 17n * P.SOL,
    reach: (w) => setPools(w, { damm: REAL.dammProtocolA + 17n * P.SOL }),
  },
  {
    name: "question 31: the pool locks 1.5 million LP (kind 12, SYNTHETIC pool)",
    kind: K.AmmLockedLpAtLeast,
    target: 1_500_000n,
    reach: (w) => setPools(w, { amm: 1_500_000n }),
  },
  {
    name: "question 28: the CLMM pool collects 300 more SOL in fees (kind 13)",
    kind: K.ClmmFeesAtLeast,
    target: REAL.clmmFees0 + 30n * GAP,
    reach: (w) => setPools(w, { clmm: REAL.clmmFees0 + 30n * GAP }),
  },
];

/** Opens by the house with two operators, two bakers join, `act` moves the pool and the clock, resolves, settles to the close. */
async function run(
  c: Case,
  usdc: boolean,
  act: (w: PoolsWorld, deadlineAt: bigint) => void,
  expected: [number, number],
) {
  const w = await poolsWorld();
  const deadlineAt = now(w.client) + WEEK;
  const ops = [(await fundedWallet(w)).address, (await fundedWallet(w)).address];
  const o = await openedPool(w, { kind: c.kind, target: c.target, deadlineAt, usdc, operators: ops });
  const { bakers, stake, spent } = await bake(w, o.campaign, usdc);
  act(w, deadlineAt);
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[c.kind]! })]));
  const k = readCampaign(w, o.campaign);
  expect([k.outcome, k.void_reason]).toEqual(expected);
  expect(k.met_late).toBe(false);
  const settled = await settleHouse(w, o.campaign, bakers);
  expect(settled.gone).toBe(true);
  if (k.outcome !== Void) {
    const [w0, l0] = k.outcome === Yes ? [0, 1] : [1, 0];
    expect(settled.paid[l0]).toBe(spent[l0]! - stake);
    expect(settled.paid[w0]! - (spent[w0]! - stake) > stake + (k.prize_lamports as bigint)).toBe(true);
  }
  return k;
}

const after = (w: PoolsWorld, deadlineAt: bigint) => {
  const c = w.client.svm.getClock();
  clockAt(w, { slot: c.slot, epoch: c.epoch, unix: deadlineAt + 1n });
};

describe("kinds 11 to 13: a pool's counter reaches its target", () => {
  for (const usdc of [false, true])
    for (const c of cases) {
      test(`${usdc ? "USDC" : "SOL"}: ${c.name}: YES at the target before the deadline, settled to the close`, async () => {
        const k = await run(c, usdc, (w) => c.reach(w), [Yes, P.VoidReason.None]);
        expect(k.kind).toBe(c.kind);
        expect(k.target).toBe(c.target);
      });
      test(`${usdc ? "USDC" : "SOL"}: ${c.name}: NO when it falls short at the deadline`, async () => {
        await run(c, usdc, after, [No, P.VoidReason.None]);
      });
      test(`${usdc ? "USDC" : "SOL"}: ${c.name}: reached only after the deadline is NO, flagged met late`, async () => {
        const w = await poolsWorld();
        const deadlineAt = now(w.client) + WEEK;
        const o = await openedPool(w, { kind: c.kind, target: c.target, deadlineAt, usdc });
        await bake(w, o.campaign, usdc);
        c.reach(w);
        after(w, deadlineAt);
        expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[c.kind]! })]));
        const k = readCampaign(w, o.campaign);
        expect([k.outcome, k.met_late]).toEqual([No, true]);
      });
      test(`${usdc ? "USDC" : "SOL"}: ${c.name}: a pool that is gone after the deadline voids UnreadableAccount`, async () => {
        const w = await poolsWorld();
        const deadlineAt = now(w.client) + WEEK;
        const o = await openedPool(w, { kind: c.kind, target: c.target, deadlineAt, usdc });
        await bake(w, o.campaign, usdc);
        // Whatever the pool held, its address now holds an account of another program.
        setFixture(w.client, "damm-sol-usdc", { at: METRIC[c.kind]!, owner: P.SPL_TOKEN_PROGRAM_ID });
        after(w, deadlineAt);
        expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[c.kind]! })]));
        const k = readCampaign(w, o.campaign);
        expect([k.outcome, k.void_reason]).toEqual([Void, P.VoidReason.UnreadableAccount]);
      });
    }
});

/** Question 35: the curve graduates within three days of its launch (kind 14). The launch is `w.launch`, ten minutes ago. */
const WINDOW = 3n * P.DAY;
const within: Case = { name: "question 35", kind: K.DbcGraduatedWithin, target: WINDOW, reach: () => {} };

describe("kind 14: a curve graduates within its window", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: graduated inside the window is YES at once, settled to the close`, async () => {
      const k = await run(within, usdc, (w) => w14(w, w.launch + 100n), [Yes, P.VoidReason.None]);
      expect(k.target).toBe(WINDOW);
    });
    test(`${usdc ? "USDC" : "SOL"}: graduated at the window's last second is YES`, async () => {
      await run(within, usdc, (w) => w14(w, w.launch + WINDOW), [Yes, P.VoidReason.None]);
    });
    test(`${usdc ? "USDC" : "SOL"}: graduated a second after the window is NO after the deadline, not flagged late`, async () => {
      await run(within, usdc, (w, d) => (w14(w, w.launch + WINDOW + 1n), after(w, d)), [No, P.VoidReason.None]);
    });
    test(`${usdc ? "USDC" : "SOL"}: never graduating is NO after the deadline`, async () => {
      await run(within, usdc, after, [No, P.VoidReason.None]);
    });
  }
  test("before the deadline a late graduation waits, and a curve with a stamp of zero is NO flagged late", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + WEEK;
    const o = await openedPool(w, { kind: K.DbcGraduatedWithin, target: WINDOW, deadlineAt });
    w14(w, w.launch + WINDOW + 1n);
    expectError(
      await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[K.DbcGraduatedWithin]! })]),
      "NotResolvableYet",
    );
    w14(w, 0n);
    after(w, deadlineAt);
    expectOk(
      await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[K.DbcGraduatedWithin]! })]),
    );
    const k = readCampaign(w, o.campaign);
    expect([k.outcome, k.met_late]).toEqual([No, true]);
  });
});

describe("kinds 11 to 14: what an opening refuses", () => {
  const week = (w: PoolsWorld) => now(w.client) + WEEK;
  const ask = (w: PoolsWorld, kind: number, over: Record<string, unknown> = {}) => ({
    kind,
    target: cases.concat([within]).find((c) => c.kind === kind)!.target,
    deadlineAt: week(w),
    ...over,
  });

  test("a wallet needs the kind's and the source's public bits; the house does not", async () => {
    for (const kind of [K.DammV2FeesAtLeast, K.AmmLockedLpAtLeast, K.ClmmFeesAtLeast, K.DbcGraduatedWithin]) {
      const closed = await poolsWorld({ public: false });
      expectError((await openPool(closed, { ...ask(closed, kind), path: "paid" })).sent, "SourceNotPublic");
      expectOk((await openPool(closed, { ...ask(closed, kind), path: "house" })).sent);
      const open = await poolsWorld();
      expectOk((await openPool(open, { ...ask(open, kind), path: "paid" })).sent);
    }
  });

  test("a source whose floor is zero refuses the opening, the house's too (SubjectBelowFloor); an unset section refuses all", async () => {
    const floors = (source: number) => Array.from({ length: 14 }, (_, i) => (i === source ? 0 : 50_000));
    for (const [kind, source] of [
      [K.DammV2FeesAtLeast, 6],
      [K.AmmLockedLpAtLeast, 7],
      [K.ClmmFeesAtLeast, 8],
      [K.DbcGraduatedWithin, 5],
    ] as const) {
      const w = await poolsWorld({ floors: floors(source) });
      for (const path of ["house", "paid"] as const)
        expectError((await openPool(w, { ...ask(w, kind), path })).sent, "SubjectBelowFloor");
    }
    const unset = await poolsWorld({ formats: false });
    expectError((await openPool(unset, ask(unset, K.DammV2FeesAtLeast))).sent, "FormatsSectionUnset");
  });

  test("the readers' rows on the binary: owner, layout, the target reached, too close, and a pool with no SOL side", async () => {
    const w = await poolsWorld();
    const kind = K.DammV2FeesAtLeast;
    expectError((await openPool(w, ask(w, kind, { target: REAL.dammProtocolA }))).sent, "TargetAlreadyTouched");
    expectError((await openPool(w, ask(w, kind, { target: REAL.dammProtocolA + 1n }))).sent, "TargetTooClose");
    expectError((await openPool(w, ask(w, kind, { metric: CLMM_POOL }))).sent, "ReaderWrongOwner");
    expectError((await openPool(w, ask(w, K.ClmmFeesAtLeast, { metric: DAMM_POOL }))).sent, "ReaderWrongOwner");
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => data.fill(7, 168, 232) });
    expectError((await openPool(w, ask(w, kind))).sent, "PoolHasNoSolSide");
    setFixture(w.client, "damm-sol-usdc", { mutate: (data) => (data[0] ^= 1) });
    expectError((await openPool(w, ask(w, kind))).sent, "ReaderBadLayout");
  });

  test("kind 14's rows: the config, a launch by slot, the window's bounds and end, a curve already graduated, a window already over", async () => {
    const w = await poolsWorld();
    const ok = ask(w, K.DbcGraduatedWithin);
    const noConfig = (await openPool(w, { ...ok, config: false })).sent;
    expect(!noConfig.ok && noConfig.error.includes("NotEnoughAccountKeys")).toBe(true);
    expectError((await openPool(w, { ...ok, config: CLMM_POOL })).sent, "CurveConfigMismatch");
    expectError((await openPool(w, { ...ok, target: 59n })).sent, "WindowOutOfRange");
    expectError((await openPool(w, { ...ok, target: 31_536_001n })).sent, "WindowOutOfRange");
    expectError(
      (await openPool(w, { ...ok, target: WINDOW, deadlineAt: now(w.client) + P.DAY })).sent,
      "WindowOutOfRange",
    );
    setPools(w, { dbc: { launch: w.launch - 4n * P.DAY } });
    expectError((await openPool(w, ok)).sent, "AnswerImpossibleAtBirth");
    setPools(w, { dbc: { launch: w.launch, graduatedAt: w.launch + 5n } });
    expectError((await openPool(w, ok)).sent, "TargetAlreadyTouched");
    setPools(w, { dbc: { launch: 400_000_000n } });
    expectError((await openPool(w, ok)).sent, "ReaderBadLayout");
    // 10% of the 85 SOL threshold must still be missing: 76.5 SOL raised opens, one lamport more is too close.
    setPools(w, { dbc: { launch: w.launch, raised: 76_500_000_001n } });
    expectError((await openPool(w, ok)).sent, "TargetTooClose");
    setPools(w, { dbc: { launch: w.launch, raised: 76_500_000_000n } });
    expectOk((await openPool(w, ok)).sent);
    setPools(w, {});
    setFixture(w.client, "dbc-config-85sol", { mutate: (data) => (data[234] = 0) });
    expectError((await openPool(w, ok)).sent, "CurveStartsBySlot");
    expect(DBC_CONFIG).toBeDefined();
  });
});

/**
 * Purpose: what an opening of kinds 11 to 14 refuses on the binary in LiteSVM (QUESTION-FORMATS-SPEC sections 3.2, 5.3, 6.1 and
 *          12; Sprint 53): a wallet without the public bits (`SourceNotPublic`), a source whose floor is zero (`SubjectBelowFloor`),
 *          the formats section unset, each reader's rows in their order, kind 14's config and window. The openings that succeed
 *          and settle are ./questions-pools.test.ts's. Needs the SBF build (the devnet one). Filter:
 *          `bun test tests/ -t "what an opening refuses"`.
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { CLMM_POOL, DAMM_POOL, openPool, poolsWorld, REAL, setPools, type PoolsWorld } from "./questions-pools-kit";
import { setFixture } from "./readers";
import { expectError, expectOk, now } from "./setup";

const WEEK = 7n * P.DAY;
const K = P.ReaderKind;
const GAP = 10_000_000_000n;
const WINDOW = 3n * P.DAY;
const TARGETS: Record<number, bigint> = {
  [K.DammV2FeesAtLeast]: REAL.dammProtocolA + 17n * P.SOL,
  [K.AmmLockedLpAtLeast]: 1_500_000n,
  [K.ClmmFeesAtLeast]: REAL.clmmFees0 + 30n * GAP,
  [K.DbcGraduatedWithin]: WINDOW,
};

describe("kinds 11 to 14: what an opening refuses", () => {
  const week = (w: PoolsWorld) => now(w.client) + WEEK;
  const ask = (w: PoolsWorld, kind: number, over: Record<string, unknown> = {}) => ({
    kind,
    target: TARGETS[kind]!,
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
  });
});

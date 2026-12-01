/**
 * Purpose: kinds 11 to 15, 17 and 18 through the binary in LiteSVM (QUESTION-FORMATS-SPEC sections 3.3, 5.3, 6.1, 7.9 and 12;
 *          questions 26, 27, 28, 31, 34, 35, 41 and 49, Sprints 53 and 54), in SOL and in USDC: opened by the house with two operator keys,
 *          joined on both sides, resolved YES (the counter reaches its target, or the curve graduates inside its window),
 *          NO (it does not, or the curve graduates after the window) and voided when the pool is gone, then settled to the
 *          close. Kinds 11 and 13 run on REAL mainnet bytes (a DAMM v2 pool; Raydium's CLMM pool RE-OWNED to the devnet
 *          program), kind 14 on REAL DBC bytes with two fields EDITED. Kind 12 runs on the REAL captured older-AMM pool (`house-amm-pool-mainnet`) with its counter EDITED when a scenario moves it. Needs the SBF build
 *          (the devnet one). Filter: `bun test tests/ -t "kinds 11 to 13, 15"`.
 * Version: 0.4.0 (Sprint 54's fix round: the join on a full curve, both late-stamp cases, the titles; 0.3.0, Sprint 54: kind 12 on the real pool, its counter edited; 0.2.0, Sprint 53's fix round: no kind 12, kind 14's deadline is the window's end, met_late as kind 5's)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import type { Address } from "@solana/kit";
import { describe, expect, test } from "bun:test";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { join, readCampaign } from "./flows";
import * as P from "./program";
import { clockAt } from "./questions-clock-kit";
import { bake } from "./questions-clock-settle";
import { openedPool } from "./questions-pools-open";
import { METRIC, poolsWorld, REAL, setPools, windowDeadline, type PoolsWorld } from "./questions-pools-kit";
import { settleHouse } from "./questions-pools-settle";
import { setFixture } from "./readers";
import { expectError, expectOk, fundedWallet, now, send } from "./setup";

const WEEK = 7n * P.DAY;
const { Yes, No, Void } = P.Outcome;
const K = P.ReaderKind;
const GAP = 10_000_000_000n;

/** One kind's question: its target, how its pool reaches it, and the scenarios' outcomes. */
type Case = {
  name: string;
  kind: number;
  target: bigint;
  reach: (w: PoolsWorld) => void;
  /** The deadline: a week out, unless the kind's rule says otherwise (kind 14's is the window's end). */
  deadline?: (w: PoolsWorld) => bigint;
};
const w14 = (w: PoolsWorld, graduatedAt: bigint) => setPools(w, { dbc: { launch: w.launch, graduatedAt } });
const cases: Case[] = [
  {
    name: "question 27: the house pool earns 17 SOL in fees from its opening (kind 11)",
    kind: K.DammV2FeesAtLeast,
    target: REAL.dammProtocolA + 17n * P.SOL,
    reach: (w) => setPools(w, { damm: REAL.dammProtocolA + 17n * P.SOL }),
  },
  {
    name: "question 31: the house pool locks 0.01 of an LP's 1e18 more (kind 12)",
    kind: K.AmmLockedLpAtLeast,
    target: REAL.ammLocked + 10n ** 16n,
    reach: (w) => setPools(w, { amm: REAL.ammLocked + 10n ** 16n }),
  },
  {
    name: "question 34: the pepper curve graduates (kind 15; the REAL devnet curve, its phase and stamp EDITED, the stamp after the deadline)",
    kind: K.PepperGraduated,
    target: REAL.pepperSeed,
    reach: (w) => setPools(w, { curve: { phase: 2, stamp: now(w.client) + WEEK + 10n } }),
  },
  {
    name: "question 41: the house Kamino vault earns 17 SOL more in performance fees (kind 17; the REAL mainnet vault, its fee rate and counter EDITED)",
    kind: K.KaminoVaultFeesAtLeast,
    target: REAL.vaultFees + 17n * P.SOL,
    reach: (w) => setPools(w, { vault: REAL.vaultFees + 17n * P.SOL }),
  },
  {
    name: "question 49: the house buyback burns 10 trillion more units (kind 18; the REAL BurnState, the counter EDITED upward)",
    kind: K.HubBurnedAtLeast,
    target: REAL.hubBurned + 10n ** 13n,
    reach: (w) => setPools(w, { hub: REAL.hubBurned + 10n ** 13n }),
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
  metLate = false,
) {
  const w = await poolsWorld();
  const deadlineAt = c.deadline ? c.deadline(w) : now(w.client) + WEEK;
  const ops = [(await fundedWallet(w)).address, (await fundedWallet(w)).address];
  const o = await openedPool(w, { kind: c.kind, target: c.target, deadlineAt, usdc, operators: ops });
  const { bakers, stake, spent } = await bake(w, o.campaign, usdc);
  act(w, deadlineAt);
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[c.kind]! })]));
  const k = readCampaign(w, o.campaign);
  expect([k.outcome, k.void_reason]).toEqual(expected);
  expect(k.met_late).toBe(metLate);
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

describe("kinds 11 to 13, 15, 17 and 18: a counter or a curve reaches its target (REAL bytes, the CLMM pool RE-OWNED, the counter or the phase EDITED to reach it)", () => {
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

describe("kind 15: the stamp decides after the deadline, and a full curve waits for its keeper", () => {
  const curve = (w: PoolsWorld, phase: number, stamp: bigint) => setPools(w, { curve: { phase, stamp } });
  const resolve = (w: PoolsWorld, campaign: Address) =>
    send(w, [buildResolveCampaign({ campaign, metricAccount: METRIC[K.PepperGraduated]! })]);
  for (const usdc of [false, true])
    test(`${usdc ? "USDC" : "SOL"}: a stamp inside the deadline read after it is YES, a stamp past it NO flagged met late`, async () => {
      for (const [offset, outcome, late] of [
        [-5n, Yes, false],
        [5n, No, true],
      ] as const) {
        const w = await poolsWorld();
        const deadlineAt = now(w.client) + WEEK;
        const o = await openedPool(w, { kind: K.PepperGraduated, target: REAL.pepperSeed, deadlineAt, usdc });
        await bake(w, o.campaign, usdc);
        curve(w, 2, deadlineAt + offset);
        after(w, deadlineAt);
        expectOk(await resolve(w, o.campaign));
        const k = readCampaign(w, o.campaign);
        expect([k.outcome, k.met_late]).toEqual([outcome, late]);
      }
    });
  test("a full curve (phase 1) locks joins and waits for the keeper: a join is OutcomeKnowable, NotResolvableYet before the deadline, NO after it", async () => {
    const w = await poolsWorld();
    const deadlineAt = now(w.client) + WEEK;
    const o = await openedPool(w, { kind: K.PepperGraduated, target: REAL.pepperSeed, deadlineAt });
    // Bonding (phase 0): a join is taken; full (phase 1): the next one is refused, and so is a join on the other side.
    expectOk(await join(w, await fundedWallet(w), o.campaign, { side: P.Side.Yes, amount: P.SOL }));
    curve(w, 1, 0n);
    for (const side of [P.Side.No, P.Side.Yes])
      expectError(await join(w, await fundedWallet(w), o.campaign, { side, amount: P.SOL }), "OutcomeKnowable");
    expectError(await resolve(w, o.campaign), "NotResolvableYet");
    after(w, deadlineAt);
    expectOk(await resolve(w, o.campaign));
    const k = readCampaign(w, o.campaign);
    expect([k.outcome, k.met_late]).toEqual([No, false]);
  });
});

/** Question 35: the curve graduates within three days of its launch (kind 14). The launch is `w.launch`, ten minutes ago. */
const WINDOW = 3n * P.DAY;
const within: Case = {
  name: "question 35",
  kind: K.DbcGraduatedWithin,
  target: WINDOW,
  reach: () => {},
  deadline: (w) => windowDeadline(w, WINDOW),
};

describe("kind 14: a curve graduates within its window (REAL DBC bytes with the launch, the config and the stamp EDITED)", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: graduated inside the window is YES at once, settled to the close`, async () => {
      const k = await run(within, usdc, (w) => w14(w, w.launch + 100n), [Yes, P.VoidReason.None]);
      expect(k.target).toBe(WINDOW);
    });
    test(`${usdc ? "USDC" : "SOL"}: graduated at the window's last second is YES`, async () => {
      await run(within, usdc, (w) => w14(w, w.launch + WINDOW), [Yes, P.VoidReason.None]);
    });
    test(`${usdc ? "USDC" : "SOL"}: graduated a second after the window is NO after the deadline, flagged met late as kind 5's`, async () => {
      await run(within, usdc, (w, d) => (w14(w, w.launch + WINDOW + 1n), after(w, d)), [No, P.VoidReason.None], true);
    });
    test(`${usdc ? "USDC" : "SOL"}: never graduating is NO after the deadline`, async () => {
      await run(within, usdc, after, [No, P.VoidReason.None]);
    });
  }
  for (const [what, stamp] of [
    ["a late stamp", (w: PoolsWorld) => w.launch + WINDOW + 1n],
    ["a stamp of zero", () => 0n],
  ] as const)
    test(`before the deadline ${what === "a late stamp" ? "a late graduation waits; " : ""}after it, ${what} is NO flagged met late`, async () => {
      const w = await poolsWorld();
      const deadlineAt = windowDeadline(w, WINDOW);
      const o = await openedPool(w, { kind: K.DbcGraduatedWithin, target: WINDOW, deadlineAt });
      const resolveIt = () =>
        send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[K.DbcGraduatedWithin]! })]);
      w14(w, stamp(w));
      if (what === "a late stamp") expectError(await resolveIt(), "NotResolvableYet");
      after(w, deadlineAt);
      expectOk(await resolveIt());
      const k = readCampaign(w, o.campaign);
      expect([k.outcome, k.met_late]).toEqual([No, true]);
    });
});

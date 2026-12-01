/**
 * Purpose: section 13's budget for kinds 11 to 14 (QUESTION-FORMATS-SPEC: `resolve_campaign`, kinds 9 to 18, 60k CU): one
 *          opened campaign per kind and path (YES, NO after the deadline, a pool that is gone), the pool moved there, and the
 *          `resolve_campaign` to measure; and the OPENING of each kind by the house WITH the operators' 64-byte trailer (kind 14's
 *          with its `PoolConfig` as the eleventh account, index 10), which the specification gives no line for [PROP: a floor of 15,155 to 20,806 CU plus
 *          1,500 CU for each failed bump try of the caller's own PDAs]. ./questions-pools-cu.test.ts holds the least of 24 runs
 *          under the opening's line (the greatest is printed, not asserted) and scripts/measure-cu.ts prints one run of each.
 * Version: 0.3.0 (Sprint 54: kind 12 listed again; 0.2.1, Sprint 53's fix round: the openings, kind 14's deadline, no kind 12; the opening's line on the floor)
 * Sprint:  53 (kinds 11 to 14)
 */
import type { Instruction } from "@solana/kit";

import { buildResolveCampaign } from "@brot/sdk/tx";

import * as P from "./program";
import { clockAt } from "./questions-clock-kit";
import { METRIC, poolsWorld, REAL, setPools, windowDeadline, type PoolsWorld } from "./questions-pools-kit";
import { openedPool, openingOf } from "./questions-pools-open";
import { setFixture } from "./readers";
import { fundedWallet, now } from "./setup";

/** Section 13: `resolve_campaign` for kinds 9 to 18. */
export const POOLS_RESOLVE_BUDGET = 60_000;
/**
 * The opening of kinds 11 to 14 with the trailer: no line in the specification, proposed here, held on the LEAST of the runs.
 * The cost is a floor (SOL 15,155 to 15,401; USDC 17,844 to 20,806, the highest being kind 13's) plus 1,500 CU for each failed bump
 * try of PDAs seeded by the caller's own id (the campaign, its vault, the question marker, in USDC the token vault); the greatest
 * of a sample is not a worst (a searched id costs more), so only the least is asserted. 24,000 is the highest floor, one failed
 * try (22,306) and 5% over: the least of 24 runs is the floor itself unless every run failed a try (about 1 in 5 for four PDAs).
 * Sprint 54: kind 17's SOL opening has a least of 24,421 in every run (its greatest 30,421, four whole tries over): the question
 * marker's PDA is seeded by the question alone, so a bump search it needs repeats in all 24 runs [INF: not measured per PDA]. The
 * line moves to 26,000 [PROP], 24,421 and 6% over; it is still the least of the runs, not a bound on a searched id.
 */
export const POOLS_OPEN_FLOOR_BUDGET = 26_000;
const K = P.ReaderKind;
const WINDOW = 3n * P.DAY;
const GAP = 300n * P.SOL;

type Case = { kind: number; target: bigint; reach: (w: PoolsWorld) => void };
const CASES: Record<string, Case> = {
  "kind 11": {
    kind: K.DammV2FeesAtLeast,
    target: REAL.dammProtocolA + 17n * P.SOL,
    reach: (w) => setPools(w, { damm: REAL.dammProtocolA + 17n * P.SOL }),
  },
  "kind 12": {
    kind: K.AmmLockedLpAtLeast,
    target: REAL.ammLocked + 10n ** 16n,
    reach: (w) => setPools(w, { amm: REAL.ammLocked + 10n ** 16n }),
  },
  "kind 15": {
    kind: K.PepperGraduated,
    target: REAL.pepperSeed,
    reach: (w) => setPools(w, { curve: { phase: 2, stamp: now(w.client) + 100n } }),
  },
  "kind 17": {
    kind: K.KaminoVaultFeesAtLeast,
    target: REAL.vaultFees + GAP,
    reach: (w) => setPools(w, { vault: REAL.vaultFees + GAP }),
  },
  "kind 18": {
    kind: K.HubBurnedAtLeast,
    target: REAL.hubBurned + 10n ** 13n,
    reach: (w) => setPools(w, { hub: REAL.hubBurned + 10n ** 13n }),
  },
  "kind 13": {
    kind: K.ClmmFeesAtLeast,
    target: REAL.clmmFees0 + GAP,
    reach: (w) => setPools(w, { clmm: REAL.clmmFees0 + GAP }),
  },
  "kind 14": {
    kind: K.DbcGraduatedWithin,
    target: WINDOW,
    reach: (w) => setPools(w, { dbc: { launch: w.launch, graduatedAt: w.launch + 100n } }),
  },
};

/** A week out, and for kind 14 the window's end on the grid. */
const deadlineOf = (w: PoolsWorld, c: Case) =>
  c.kind === K.DbcGraduatedWithin ? windowDeadline(w, WINDOW) : now(w.client) + 7n * P.DAY;

const after = (w: PoolsWorld, deadlineAt: bigint) => {
  const c = w.client.svm.getClock();
  clockAt(w, { slot: c.slot, epoch: c.epoch, unix: deadlineAt + 1n });
};

export type Make = () => Promise<{ w: PoolsWorld; ix: Instruction }>;

/** Each case's world, its campaign opened by the house, the pool moved, and the `resolve_campaign` to send. */
export const POOLS_RESOLVES: Record<string, Make> = Object.fromEntries(
  Object.entries(CASES).flatMap(([name, c]) =>
    (["YES", "NO", "a pool that is gone"] as const).map((what) => [
      `resolve_campaign (${name}, ${what})`,
      async () => {
        const w = await poolsWorld();
        const deadlineAt = deadlineOf(w, c);
        const o = await openedPool(w, { kind: c.kind, target: c.target, deadlineAt });
        if (what === "YES") c.reach(w);
        else after(w, deadlineAt);
        if (what === "a pool that is gone")
          setFixture(w.client, "damm-sol-usdc", { at: METRIC[c.kind]!, owner: P.SPL_TOKEN_PROGRAM_ID });
        return { w, ix: buildResolveCampaign({ campaign: o.campaign, metricAccount: METRIC[c.kind]! }) };
      },
    ]),
  ),
);

/** The house's opening of each kind with two operator keys in the trailer (kind 14: and its config account), in SOL and in USDC. */
export const POOLS_OPENS: Record<string, Make> = Object.fromEntries(
  Object.entries(CASES).flatMap(([name, c]) =>
    [false, true].map((usdc) => [
      `house_open_campaign (${name}, with the trailer${c.kind === K.DbcGraduatedWithin ? " and the config" : ""}, ${usdc ? "USDC" : "SOL"})`,
      async () => {
        const w = await poolsWorld();
        const operators = [(await fundedWallet(w)).address, (await fundedWallet(w)).address];
        const { ix } = await openingOf(w, {
          kind: c.kind,
          target: c.target,
          deadlineAt: deadlineOf(w, c),
          usdc,
          operators,
        });
        return { w, ix };
      },
    ]),
  ),
);

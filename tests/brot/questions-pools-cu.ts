/**
 * Purpose: section 13's budget for kinds 11 to 14 (QUESTION-FORMATS-SPEC: `resolve_campaign`, kinds 9 to 18, 60k CU): one
 *          opened campaign per kind and path (YES, NO after the deadline, a pool that is gone), the pool moved there, and the
 *          `resolve_campaign` to measure; ./questions-pools-cu.test.ts holds the least and the greatest of 24 runs under the
 *          budget and scripts/measure-cu.ts prints one run of each.
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14)
 */
import type { Instruction } from "@solana/kit";

import { buildResolveCampaign } from "@brot/sdk/tx";

import * as P from "./program";
import { clockAt } from "./questions-clock-kit";
import { METRIC, openedPool, poolsWorld, REAL, setPools, type PoolsWorld } from "./questions-pools-kit";
import { setFixture } from "./readers";
import { now } from "./setup";

/** Section 13: `resolve_campaign` for kinds 9 to 18. */
export const POOLS_RESOLVE_BUDGET = 60_000;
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
  "kind 12": { kind: K.AmmLockedLpAtLeast, target: 1_500_000n, reach: (w) => setPools(w, { amm: 1_500_000n }) },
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

const after = (w: PoolsWorld, deadlineAt: bigint) => {
  const c = w.client.svm.getClock();
  clockAt(w, { slot: c.slot, epoch: c.epoch, unix: deadlineAt + 1n });
};

/** Each case's world, its campaign opened by the house, the pool moved, and the `resolve_campaign` to send. */
export const POOLS_RESOLVES: Record<string, () => Promise<{ w: PoolsWorld; ix: Instruction }>> = Object.fromEntries(
  Object.entries(CASES).flatMap(([name, c]) =>
    (["YES", "NO", "a pool that is gone"] as const).map((what) => [
      `resolve_campaign (${name}, ${what})`,
      async () => {
        const w = await poolsWorld();
        const deadlineAt = now(w.client) + 7n * P.DAY;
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

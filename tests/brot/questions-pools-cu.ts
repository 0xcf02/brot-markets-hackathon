/**
 * Purpose: section 13's budget for kinds 11 to 15, 17 and 18 (QUESTION-FORMATS-SPEC: `resolve_campaign`, kinds 9 to 18, 60k CU):
 *          one opened campaign per kind and path (YES, NO after the deadline, a pool that is gone), the pool moved there, and the
 *          `resolve_campaign` to measure; and the OPENING of each kind by the house WITH the operators' 64-byte trailer (kind 14's
 *          with its `PoolConfig` as the eleventh account, index 10), under the line the specification sets [FD 2026-11-29: 24,000 CU],
 *          held on the CU less the failed bump tries counted from the ids. ./questions-pools-cu.test.ts runs both and
 *          scripts/measure-cu.ts prints one run of each.
 * Version: 0.4.0 (Sprint 54's fix round: the line back at 24,000, held on the CU less 1,500 per failed bump try; 0.3.0 kind 12 listed again)
 * Sprint:  53 (kinds 11 to 14), 54 (kinds 12, 15, 17, 18)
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
 * The opening of kinds 11 to 15, 17 and 18 with the trailer: Ronaldo's line, 24,000 CU [FD 2026-11-29, Part B's four rules], held on the
 * opening's own cost: the CU the opening spent LESS 1,500 CU for each failed bump try of the PDAs the opening searches (the
 * campaign's, its vault's and the question marker's, in USDC the vault's token account), counted here from the ids. The cost is a
 * floor (SOL 15,103 to 15,538; USDC 17,844 to 20,806, the highest being kind 13's) plus those tries. A run draws random wallets
 * and campaign ids, and the question marker is seeded by the question alone, so the same question needs the same tries in every
 * run (kind 17's SOL question fails 6 tries, 9,000 CU, in every world, the red team's R5): the raw CU depends on the address a
 * question happens to hash to, the CU less its tries does not (in SOL, exactly; in USDC the token program's own cost still moves it by amounts
 * that are not whole tries, 12,347 to 18,188 CU in the fix round's run, so only the line is held there), and that is what the line guards. The raw figures are printed.
 */
export const POOLS_OPEN_FLOOR_BUDGET = 24_000;
/** What one failed bump try of a PDA search costs the program, in compute units. */
export const BUMP_TRY_CU = 1_500;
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

/** `tries`: the failed bump tries of the PDAs an opening searches (counted from its ids), for the rows that hold the line on the CU less them. */
export type Make = () => Promise<{ w: PoolsWorld; ix: Instruction; tries?: number }>;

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
        const { ix, tries } = await openingOf(w, {
          kind: c.kind,
          target: c.target,
          deadlineAt: deadlineOf(w, c),
          usdc,
          operators,
        });
        return { w, ix, tries };
      },
    ]),
  ),
);

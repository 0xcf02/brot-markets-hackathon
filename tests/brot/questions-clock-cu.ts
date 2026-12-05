/**
 * Purpose: section 13's budget for kinds 9 and 10 (QUESTION-FORMATS-SPEC 1.0.2: `resolve_campaign`, kinds 9 to 18, 60k
 *          CU): one opened campaign per path through each reader, the clock moved there, and the `resolve_campaign` to
 *          measure; scripts/measure-cu.ts prints them and ./questions-clock-cu.test.ts holds them under the budget.
 *          Kind 10's YES needs injected epoch stake, so it is measured on Mollusk (`stake_share_mollusk.rs`); LiteSVM
 *          runs its NO, which reads the same two stakes.
 * Version: 0.2.0 (the fix round: kind 10's closed vote account, which now resolves on the stakes alone)
 * Sprint:  46 (the Clock and stake-share kinds)
 */
import type { Address, Instruction } from "@solana/kit";

import { buildResolveCampaign } from "@brot/sdk/tx";

import * as P from "./program";
import {
  CLOCK_SYSVAR,
  clockAt,
  E0,
  EPOCH_SCHEDULE_SYSVAR,
  firstSlot,
  opened,
  questionsWorld,
  S0,
  VOTE,
  type Clock,
  type QuestionsWorld,
} from "./questions-clock-kit";
import { setRawAccount } from "./readers";
import { now } from "./setup";

/** Section 13: `resolve_campaign` for kinds 9 to 18. */
export const RESOLVE_BUDGET = 60_000;

type Case = {
  kind: number;
  metric: Address;
  target: bigint;
  epoch?: bigint;
  at: (d: bigint) => Clock;
  edit?: (w: QuestionsWorld) => void;
};
const N = S0 + 2_000_000n;
const EN = E0 + 2n;
const CASES: Record<string, Case> = {
  "kind 9, slot, YES": { kind: 9, metric: CLOCK_SYSVAR, target: N, at: (d) => ({ slot: N, epoch: E0, unix: d - 1n }) },
  "kind 9, slot, a late read voided": {
    kind: 9,
    metric: CLOCK_SYSVAR,
    target: N,
    at: (d) => ({ slot: N + 151n, epoch: E0, unix: d + 302n }),
  },
  "kind 9, epoch, YES from its start": {
    kind: 9,
    metric: EPOCH_SCHEDULE_SYSVAR,
    target: EN,
    at: (d) => ({ slot: firstSlot(EN) + 1n, epoch: EN, unix: d + 60n, start: d - 60n }),
  },
  "kind 9, epoch, a later epoch voided": {
    kind: 9,
    metric: EPOCH_SCHEDULE_SYSVAR,
    target: EN,
    at: (d) => ({ slot: firstSlot(EN + 1n) + 1n, epoch: EN + 1n, unix: d + 3n * P.DAY, start: d + 3n * P.DAY }),
  },
  "kind 10, NO in E": {
    kind: 10,
    metric: VOTE,
    target: 300n,
    epoch: E0 + 1n,
    at: (d) => ({ slot: firstSlot(E0 + 1n) + 1n, epoch: E0 + 1n, unix: d - P.DAY }),
  },
  "kind 10, its vote account closed, after the deadline": {
    kind: 10,
    metric: VOTE,
    target: 300n,
    epoch: E0 + 1n,
    at: (d) => ({ slot: firstSlot(E0 + 1n) + 1n, epoch: E0 + 1n, unix: d + 1n }),
    edit: (w) => setRawAccount(w.client, VOTE, new Uint8Array(0), P.SYSTEM_PROGRAM_ID),
  },
};

/** Each case's world, its campaign opened, the clock moved, and the `resolve_campaign` to send. */
export const RESOLVES: Record<string, () => Promise<{ w: QuestionsWorld; ix: Instruction }>> = Object.fromEntries(
  Object.entries(CASES).map(([name, c]) => [
    `resolve_campaign (${name})`,
    async () => {
      const w = await questionsWorld();
      const deadlineAt = now(w.client) + 7n * P.DAY;
      const o = await opened(w, { kind: c.kind, metric: c.metric, target: c.target, deadlineAt, epoch: c.epoch });
      clockAt(w, c.at(deadlineAt));
      c.edit?.(w);
      return { w, ix: buildResolveCampaign({ campaign: o.campaign, metricAccount: c.metric }) };
    },
  ]),
);

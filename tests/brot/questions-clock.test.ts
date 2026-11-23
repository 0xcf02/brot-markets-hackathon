/**
 * Purpose: questions 50 and 51 on kind 9, `ClockAtLeast` (QUESTION-FORMATS-SPEC 1.0.2 sections 3.3, 3.4 and 6.1),
 *          through the binary in LiteSVM, in SOL and in USDC: "Does devnet reach slot N before D?" and "Does epoch N
 *          start before D?", opened by a paid opening, joined on both sides, resolved YES, NO and voided
 *          `MissedWindow` (a tie and a late read for the slot, a later epoch whose start no longer shows for the
 *          epoch), then tallied, finalized and settled to the close: the winners take the pot, and a void returns
 *          every entry and the opening fee with the prize (a house failure). Needs the SBF build (the devnet one).
 *          Filter: `bun test tests/ -t "question 5"`.
 * Version: 0.1.0
 * Sprint:  46 (the Clock and stake-share kinds)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { buildResolveCampaign } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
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
  type Clock,
} from "./questions-clock-kit";
import { bake, settleAll } from "./questions-clock-settle";
import { expectOk, now, send } from "./setup";

const WEEK = 7n * P.DAY;
const { Yes, No, Void } = P.Outcome;
const { None, MissedWindow } = P.VoidReason;

type Scenario = { name: string; at: (d: bigint) => Clock; outcome: number; reason: number; late?: boolean };

/** Opens on `metric` with `target`, two bakers join, the clock moves to the scenario's, resolves, settles everything. */
async function run(metric: Address, target: bigint, s: Scenario, usdc: boolean) {
  const w = await questionsWorld();
  const deadlineAt = now(w.client) + WEEK;
  const o = await opened(w, { kind: P.ReaderKind.ClockAtLeast, metric, target, deadlineAt, usdc });
  expect(o.sdkMarker).toBe(o.marker);
  const { bakers, stake, spent } = await bake(w, o.campaign, usdc);
  clockAt(w, s.at(deadlineAt));
  expectOk(await send(w, [buildResolveCampaign({ campaign: o.campaign, metricAccount: metric })]));
  const c = readCampaign(w, o.campaign);
  expect([c.outcome, c.void_reason, c.met_late]).toEqual([s.outcome, s.reason, s.late ?? false]);
  const settled = await settleAll(w, o.campaign, bakers);
  expect(settled.gone).toBe(true);
  const prizeAndFee = (c.prize_lamports as bigint) + (c.opening_fee_lamports as bigint);
  if (s.outcome === Void) {
    // A house failure: every entry back whole, and the opening fee back with the prize.
    expect(settled.paid).toEqual(spent);
    expect(settled.toOpener).toBe(prizeAndFee);
  } else {
    // A Split: the winner takes the losing side and the prize, less Brot's fee; the prize returns nothing.
    // A SOL entry returns its rents (what it spent beyond the stake) whatever the side.
    const [w0, l0] = s.outcome === Yes ? [0, 1] : [1, 0];
    const rent = (i: number) => spent[i]! - stake;
    expect(settled.paid[l0]).toBe(rent(l0));
    expect(settled.paid[w0]! - rent(w0) > stake + (c.prize_lamports as bigint)).toBe(true);
    expect(settled.toOpener).toBe(0n);
  }
  return c;
}

/** Question 50: slot `S0 + 2,000,000`, between both paces in a week. */
const N = S0 + 2_000_000n;
const slotScenarios: Scenario[] = [
  {
    name: "YES at the target before the deadline",
    at: (d) => ({ slot: N, epoch: E0, unix: d - 100n }),
    outcome: Yes,
    reason: None,
  },
  {
    name: "NO a slot short after the deadline",
    at: (d) => ({ slot: N - 1n, epoch: E0, unix: d + 1n }),
    outcome: No,
    reason: None,
  },
  {
    name: "a tie: ten slots past it, ten seconds after the deadline, voids MissedWindow",
    at: (d) => ({ slot: N + 10n, epoch: E0, unix: d + 10n }),
    outcome: Void,
    reason: MissedWindow,
  },
  {
    name: "a late read, 151 slots past it, its widened interval at the deadline, voids MissedWindow",
    at: (d) => ({ slot: N + 151n, epoch: E0, unix: d + 302n }),
    outcome: Void,
    reason: MissedWindow,
  },
  {
    name: "a late read past the Clock's 300 s grace voids MissedWindow",
    at: (d) => ({ slot: N + 151n, epoch: E0, unix: d + 303n }),
    outcome: Void,
    reason: MissedWindow,
  },
  {
    name: "150 slots past it, 151 s after the deadline, inside the grace: NO, flagged met late",
    at: (d) => ({ slot: N + 150n, epoch: E0, unix: d + 151n }),
    outcome: No,
    reason: None,
    late: true,
  },
  {
    name: "a two-hour halt: the first slot after it, two hours past the deadline, voids MissedWindow",
    at: (d) => ({ slot: N + 1n, epoch: E0, unix: d + 7_200n }),
    outcome: Void,
    reason: MissedWindow,
  },
];

describe("question 50: devnet reaches slot N before a date (kind 9)", () => {
  for (const usdc of [false, true])
    for (const s of slotScenarios)
      test(`${usdc ? "USDC" : "SOL"}: ${s.name}, settled to the close`, async () => {
        const c = await run(CLOCK_SYSVAR, N, s, usdc);
        expect(c.kind).toBe(P.ReaderKind.ClockAtLeast);
      });
});

/** Question 51: epoch `E0 + 2`, 764,000 slots ahead at the opening. */
const EN = E0 + 2n;
const inEpoch = (epoch: bigint, start: bigint, unix: bigint): Clock => ({
  slot: firstSlot(epoch) + 1_000n,
  epoch,
  unix,
  start,
});
const epochScenarios: Scenario[] = [
  {
    name: "YES: the epoch started an hour before the deadline",
    at: (d) => inEpoch(EN, d - 3_600n, d - 100n),
    outcome: Yes,
    reason: None,
  },
  {
    name: "YES read after the deadline from the epoch's exact start",
    at: (d) => inEpoch(EN, d, d + 60n),
    outcome: Yes,
    reason: None,
  },
  {
    name: "NO: the epoch started a second after the deadline, flagged met late",
    at: (d) => inEpoch(EN, d + 1n, d + 60n),
    outcome: No,
    reason: None,
    late: true,
  },
  {
    name: "NO: the epoch before it after the deadline",
    at: (d) => inEpoch(EN - 1n, d - P.DAY, d + 1n),
    outcome: No,
    reason: None,
  },
  {
    name: "a later epoch, its own start past the deadline, voids MissedWindow",
    at: (d) => inEpoch(EN + 1n, d + 3n * P.DAY, d + 3n * P.DAY),
    outcome: Void,
    reason: MissedWindow,
  },
];

describe("question 51: devnet's epoch N starts before a date (kind 9)", () => {
  for (const usdc of [false, true])
    for (const s of epochScenarios)
      test(`${usdc ? "USDC" : "SOL"}: ${s.name}, settled to the close`, async () => {
        const c = await run(EPOCH_SCHEDULE_SYSVAR, EN, s, usdc);
        expect(c.observed_value).toBe(s.outcome === Void ? EN + 1n : s.name.includes("before it") ? EN - 1n : EN);
      });
});

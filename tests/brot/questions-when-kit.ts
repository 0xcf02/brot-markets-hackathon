/**
 * Purpose: what the LiteSVM tests of F9 "when" on the Clock share (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.9; Sprint 51):
 *          the pot opened on a slot's period (question 90) or on the day an epoch starts (93) a hundred thousand slots into
 *          epoch E0, the crossing as `cake_record` `what` 4 reads it, and the resolution.
 * Version: 0.1.0
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { onGrid } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import { clockAt, E0, S0 } from "./questions-clock-kit";
import { ask, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { setMainnetEpochSchedule } from "./readers";
import { expectOk, now, send } from "./setup";

export const FORMATS = (1 << 2) | (1 << PotFormat.When);
export const DAY = 86_400n;
/** Slot N lies 300,000 slots ahead: the fastest pace brings it in 16.7 hours, the slowest in 3.5 days. */
export const AHEAD = 300_000n;

export type Over = {
  usdc?: boolean;
  epoch?: boolean;
  epochStart?: bigint;
  bounds?: bigint[];
  ahead?: bigint;
  days?: bigint;
};

/** The pot opened 100,000 slots into epoch E0, on slot `S0 + ahead` or on the start of epoch E0 + 1. */
export async function opened(o: Over = {}) {
  const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockAt(w, { slot: S0, epoch: E0, unix: t, start: s0 });
  const bounds = o.bounds ?? [t + DAY, t + 2n * DAY];
  const slot = S0 + (o.ahead ?? AHEAD);
  const a = ask(w, {
    usdc: o.usdc,
    clock: true,
    format: PotFormat.When,
    answerCount: bounds.length + 2,
    values: [...bounds, ...Array<bigint>(7 - bounds.length).fill(0n), o.epoch ? 0n : slot],
    ...(o.epoch ? { epochStart: o.epochStart ?? E0 + 1n } : {}),
    marks: [{ field: o.epoch ? 1 : 0 }],
    deadlineAt: onGrid(t + (o.days ?? 3n) * DAY),
  });
  const at = await openPot(w, a);
  return { w, at, t, s0, slot, bounds, deadline: at.sent.ok ? (readPot(w, at.pot).deadline_at as bigint) : 0n };
}
export type Opened = Awaited<ReturnType<typeof opened>>;

/** The cluster at slot `slot` of epoch E0 at time `unix`, and `cake_record` `what` 4. */
export async function crossAt({ w, at, s0 }: Opened, slot: bigint, unix: bigint) {
  clockAt(w, { slot, epoch: E0, unix, start: s0 });
  return send(w, [cakeRecordIx(at.cake, at.pot, 4, 0b1, [], 0n)]);
}

export const resolved = async (o: Opened) => {
  expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
  return readCake(o.w, o.at.cake);
};

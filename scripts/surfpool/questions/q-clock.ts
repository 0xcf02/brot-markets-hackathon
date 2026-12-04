/**
 * Purpose: questions 50 and 51 on the Clock kind (kind 9, `ClockAtLeast`; QUESTION-FORMATS-SPEC 6.1) on the surfnet, in SOL and
 *          USDC: "does devnet reach slot N before a date?" and "does epoch N start before a date?". The kind and its public
 *          bits are switched on with the admin's setters, a paying wallet opens, two bakers join (YES, NO), the surfnet's
 *          clock is travelled to the target's slot (or epoch) inside the week, any wallet resolves YES into review, the review
 *          window is crossed, and everything is tallied, finalized, paid and closed with each wallet's change counted.
 *          The LiteSVM reference is tests/brot/questions-clock.test.ts ("YES at the target before the deadline").
 * Version: 0.1.0
 * Sprint:  56 (lane qp, Part A)
 */
import type { Address } from "@solana/kit";

import { CLOCK_SYSVAR_ID, EPOCH_SCHEDULE_SYSVAR_ID, Outcome, Status, VoidReason } from "@brot/sdk/read";

import { clock, expectOk, send } from "../../validator/rpc";
import { newCx, openKind, readCampaign, record, resolve, tallyAndFinalize, twoBakers } from "./campaign-flow";
import { contestAndReread } from "./campaign-contest";
import { payAll } from "./campaign-pay";
import { fresh } from "./prices";
import type { Scenario } from "./scenarios";
import { check, nowOf, pin, say, switchOn, travel, type QWorld } from "./world";

const WEEK = 7n * 86_400n;
const KIND_CLOCK = 9;
const SOURCE_CLOCK = 4;
const USDC_FEATURE = 256;
/** devnet's slot position when the run opens (523M, 2026-11), epoch 1,210 at 432,000 slots an epoch. */
const SLOT0 = 523_000_000n;
const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);

async function start(w: QWorld, usdc: boolean) {
  await switchOn(w, "kind 9 and the Clock source", {
    features: usdc ? USDC_FEATURE : 0,
    kinds: [KIND_CLOCK],
    publicKinds: [KIND_CLOCK],
    sources: [SOURCE_CLOCK],
  });
  await travel(w, { slot: SLOT0 });
  pin(w);
  await fresh(w);
  return newCx(w, usdc);
}

/** Opens on `metric` for `target`, bakes, then `reach` moves the clock; resolves YES and settles to the close. */
async function run(
  w: QWorld,
  usdc: boolean,
  metric: Address,
  target: (slot: bigint, epoch: bigint) => bigint,
  label: string,
) {
  const cx = await start(w, usdc);
  const c0 = await clock(w.rpc);
  const deadlineAt = onGrid((await nowOf(w)) + WEEK);
  const want = target(c0.slot, c0.epoch);
  const opening = await openKind(cx, { kind: KIND_CLOCK, metric, target: want, deadlineAt }, label);
  expectOk(await opening.send(), `${label}: the opening`);
  const bakers = await twoBakers(cx, opening.campaign, metric);
  record(cx, label, opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  const at = await travel(w, metric === CLOCK_SYSVAR_ID ? { slot: want } : { slot: want * 432_000n + 1_000n });
  say(
    "clock",
    `travelled to slot ${at.slot}, epoch ${at.epoch}, ${deadlineAt - at.unixTimestamp} s before the deadline`,
  );
  await fresh(w);
  expectOk(await resolve(cx, opening.campaign, metric), `${label}: resolve_campaign`);
  const c = await readCampaign(cx, opening.campaign);
  check(
    c.status === Status.InReview && c.outcome === Outcome.Yes && c.voidReason === VoidReason.None,
    `${label}: YES, in review`,
  );
  // The SOL run is contested: the team opens stage 1 and a re-read of the Clock agrees; the USDC run waits out its window.
  if (usdc) await tallyAndFinalize(cx);
  else await contestAndReread(cx, opening.campaign, metric, [], { stage: 2 });
  const paid = await payAll(cx, { outcome: "Yes" });
  return `YES at slot ${at.slot} epoch ${at.epoch}; ${paid.parties} wallets paid as owed; ${paid.left} program accounts left`;
}

/**
 * Question 51 in two scenarios, both on the epoch's own start: `yes`, the epoch starts just before the deadline and is read 100 s after it
 * (a program reading the wrong field would see the start after the deadline); `no`, it starts just after it (a start of 0 would say YES).
 */
async function runEpoch(w: QWorld, usdc: boolean, label: string, yes: boolean) {
  const cx = await start(w, usdc);
  const c0 = await clock(w.rpc);
  const want = c0.epoch + 3n;
  const startT = c0.unixTimestamp + ((want * 432_000n - c0.slot) * BigInt(w.slotMs)) / 1_000n;
  const deadlineAt = yes ? onGrid(startT + 400n) : onGrid(startT - 1n);
  const opening = await openKind(
    cx,
    { kind: KIND_CLOCK, metric: EPOCH_SCHEDULE_SYSVAR_ID, target: want, deadlineAt },
    label,
  );
  expectOk(await opening.send(), `${label}: the opening`);
  const bakers = await twoBakers(cx, opening.campaign, EPOCH_SCHEDULE_SYSVAR_ID);
  record(cx, label, opening.campaign, [opening.creator.address, ...bakers.map((b) => b.address)]);
  const at = await travel(w, { slot: want * 432_000n });
  check(
    yes ? at.unixTimestamp <= deadlineAt : at.unixTimestamp > deadlineAt,
    `${label}: the epoch starts ${yes ? "before" : "after"} the deadline`,
  );
  check(at.unixTimestamp - deadlineAt <= 299n, `${label}: the read is inside the Clock's 300 s grace of the deadline`);
  if (yes) await travel(w, { timestamp: deadlineAt + 100n });
  await fresh(w);
  expectOk(await resolve(cx, opening.campaign, EPOCH_SCHEDULE_SYSVAR_ID), `${label}: resolve_campaign`);
  const c = await readCampaign(cx, opening.campaign);
  const wanted = yes ? Outcome.Yes : Outcome.No;
  check(
    c.status === Status.InReview && c.outcome === wanted && c.voidReason === VoidReason.None,
    `${label}: ${yes ? "YES" : "NO"}, in review`,
  );
  check(c.metLate === !yes, `${label}: met late is ${!yes}`);
  if (usdc) await tallyAndFinalize(cx);
  else await contestAndReread(cx, opening.campaign, EPOCH_SCHEDULE_SYSVAR_ID, [], { stage: 2 });
  const paid = await payAll(cx, { outcome: yes ? "Yes" : "No" });
  return `${yes ? "YES" : "NO"} by the epoch's own start; ${paid.parties} wallets paid as owed`;
}

export const clockRuns: Record<string, Scenario> = {
  "50": (w, usdc) => run(w, usdc, CLOCK_SYSVAR_ID, (slot) => slot + 2_000_000n, "question 50"),
  "51": (w, usdc) => runEpoch(w, usdc, "question 51", true),
  "51n": (w, usdc) => runEpoch(w, usdc, "question 51 (NO)", false),
};

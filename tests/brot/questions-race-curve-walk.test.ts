/**
 * Purpose: the walk of a race on DBC curves (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4 and 6.8, I24; Sprint 52, part B, the delta red team's L4):
 *          a seeded house race of two, three or four curves, some graduated with a stamp, some not, by any of four fee payers: stamps
 *          (`what` 2) at any Clock time, and every other kind (`what` 0, 1, 3, 4, 5 and an unknown one) which a race on curves refuses, a
 *          liveness record included (it reads no price). After every operation the book is the model's (once per subject, at or before
 *          the deadline, while the book is open, not later than the earliest, the close lowered once), `cake_resolve` waits exactly when
 *          the model says, and at the close the earliest stamp wins or "none" does, with no liveness record anywhere. Needs the SBF build.
 *          Filter: `bun test tests/ -t "race curve walk"`. `BROT_WALK_SEEDS` sets the seeds (default 24).
 * Version: 0.1.0
 * Sprint:  52 (part B)
 */
import { describe, expect, test } from "bun:test";

import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { cakeLive, readCake } from "./questions-cake-read";
import { clockAt, book } from "./questions-new-kit";
import { opened, writeCurve } from "./questions-new-stamps-kit";
import { readPot } from "./questions-pot-kit";
import { as, Model, rng } from "./questions-race-walk-kit";
import { clockFor } from "./questions-race-walk-plan";
import { expectError, expectOk, fundedWallet, send } from "./setup";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 24);
const OPS = 24;

async function walk(seed: number) {
  const next = rng(seed + 5_000);
  const pick = (n: number) => Math.floor(next() * n);
  const n = 2 + (seed % 3);
  const o = await opened("race", { n });
  expectOk(o.at.sent);
  const { w, at, list, deadline } = o;
  const cake0 = readCake(w, at.cake);
  const opens = readPot(w, at.pot).opens_at as bigint;
  const grace = BigInt(cake0.price_grace_secs as number);
  const m = new Model(n, false, { opens, deadline, hold: BigInt(cake0.book_hold_secs), grace }, false);
  const senders = [w.client.payer, await fundedWallet(w, 10n), await fundedWallet(w, 10n), await fundedWallet(w, 10n)];
  // Each curve has completed or not; one that has carries a stamp somewhere from before the pot to after its deadline.
  const stamps = list.map(() =>
    next() < 0.7 ? deadline - BigInt(pick(40_000)) + (next() < 0.15 ? 90_000n : 0n) : undefined,
  );
  list.forEach((c, i) => writeCurve(w, c, stamps[i] === undefined ? {} : { stage: 1, stamp: stamps[i]! }));
  let clock = opens + 100n;
  clockAt(w, clock);
  let resolved = false;
  let taken = 0;
  for (let op = 0; op < OPS; op++) {
    // Small steps while the book is open (the first half), hours to days, then the deadline's own edges, in order (the plan's Clock).
    if (!resolved && op > 0) {
      const to = clockFor(op, OPS, clock, { opens, deadline, closes: m.closes, grace }, pick);
      if (to > clock) clock = to;
    }
    clockAt(w, clock);
    const s = pick(n);
    const r = next();
    const what = r < 0.5 ? 2 : [0, 1, 3, 4, 5, 6, 255][pick(7)]!;
    const mask = 1 << s;
    const sent = await send(as(w, senders[pick(4)]!), [cakeRecordIx(at.cake, at.pot, what, mask, [list[s]!], 0n)]);
    const stamp = stamps[s];
    const expected = what === 2 && !resolved && stamp !== undefined && m.offerStamp(s, stamp, clock);
    expect([op, what, sent.ok]).toEqual([op, what, expected]);
    if (expected) taken++;
    const now = book(w, at);
    expect([now.closes, now.info, now.cake.recorded, m.moved <= 1]).toEqual([m.closes, m.info, m.recorded, true]);
    for (let i = 0; i < n; i++) expect(now.cake.records[i].event_at).toEqual(m.best[i] ?? 0n);
    expect(cakeLive(w, at.cake)).toMatchObject({ made: 0, stale: 0, exponentChanged: 0 });
    expect(now.cake.state !== 0).toBe(resolved);
    if (!resolved) {
      if (m.verdict(clock).kind === "wait")
        expectError(await send(w, [cakeResolveIx(at.cake, at.pot)]), "NotResolvableYet");
      else if (next() < 0.3 && op < OPS - 4) {
        expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
        resolved = true;
      }
    }
  }
  if (!resolved) {
    clock = clock > m.closes ? clock : m.closes;
    clockAt(w, clock);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  }
  const v = m.verdict(clock);
  if (v.kind !== "winners") throw new Error("a race on curves never voids or waits at its close");
  const cake = readCake(w, at.cake);
  expect([cake.state, cake.winners, cake.event_at, cake.void_reason]).toEqual([1, v.winners, v.eventAt, 0]);
  return taken;
}

describe("race curve walk", () => {
  test(`${SEEDS} seeds of ${OPS} operations: stamps are the model's, every other kind is refused, no liveness is read or needed`, async () => {
    let taken = 0;
    for (let seed = 1; seed <= SEEDS; seed++) taken += await walk(seed);
    // A curve completes in seven seeds of ten and the Clock is small while the book is open: at least one stamp a seed, as a correct walk gives.
    expect(taken).toBeGreaterThanOrEqual(SEEDS);
    console.log(`race curve walk: ${SEEDS} seeds, ${SEEDS * OPS} operations, ${taken} stamps taken`);
  }, 600_000);
});

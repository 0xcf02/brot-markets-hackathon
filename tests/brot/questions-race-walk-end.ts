/**
 * Purpose: how the race walk ends (Sprint 52, part B): `cake_resolve` at the Clock the model says, its result against the model's
 *          verdict (the winners and the decisive minute, or a void whose reason is one of the failures present), the stage-2 case when an
 *          earlier provable touch came after the book closed, and every wallet back to its start whenever the race is void.
 * Version: 0.1.0
 * Sprint:  52 (a race's liveness)
 */
import { expect } from "bun:test";
import type { KeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { cakeResolveIx, proofsAt } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { potContestIx, potDecideIx, potRereadIx } from "./questions-pot-flow";
import { FIXTURE, type PotAt, type potWorld, readPot } from "./questions-pot-kit";
import { clockAt, closeOut, type Feed, LIVE } from "./questions-new-kit";
import { settleAll } from "./questions-pot-settle-kit";
import { priceFor, type Model } from "./questions-race-walk-kit";
import { balance, expectError, expectOk, send } from "./setup";

const REASON: Record<string, number> = {
  StaleFeed: P.VoidReason.StaleFeed,
  ExponentChanged: P.VoidReason.ExponentChanged,
  MissedWindow: P.VoidReason.MissedWindow,
};

/** What a walk carries to its end. */
export type Run = {
  w: Awaited<ReturnType<typeof potWorld>>;
  at: PotAt;
  m: Model;
  feeds: Feed[];
  percent: boolean;
  opens: bigint;
  deadline: bigint;
  bakers: KeyPairSigner[];
  start: bigint[];
  next: () => number;
  /** Records what is missing and recordable now, as a wallet would (a baseline, a liveness record); the model is told. */
  help: (clock: bigint) => Promise<void>;
  /** Whether the walk's end records what is missing (true) or lets the windows lapse (false). */
  helps: boolean;
};

const NAME = Object.fromEntries(Object.entries(REASON).map(([k, v]) => [v, k]));

/** The walk's end: the clock to the book's close, waiting resolved by help or by the windows' lapse, then the result. */
export async function finish(r: Run, clock0: bigint, resolvedAlready: boolean) {
  const { w, at, m, deadline } = r;
  let clock = clock0;
  if (!resolvedAlready) {
    clock = clock > m.closes ? clock : m.closes;
    for (let round = 0; round < 6; round++) {
      clockAt(w, clock);
      const v = m.verdict(clock);
      if (v.kind !== "wait") break;
      expectError(await send(w, [cakeResolveIx(at.cake, at.pot)]), "NotResolvableYet");
      if (r.helps) await r.help(clock);
      else clock = deadline + m.t.grace + 1n;
      if (clock < deadline + 10n) clock = deadline + 10n;
    }
    clockAt(w, clock);
    expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  }
  const cake = readCake(w, at.cake);
  const v = m.verdict(clock);
  if (v.kind === "wait") throw new Error("the walk ended with a race that waits");
  if (v.kind === "winners") {
    expect([cake.state, cake.winners, cake.event_at, cake.void_reason]).toEqual([1, v.winners, v.eventAt, 0]);
    // Unless an earlier provable touch came after the book closed, the decisive minute is the earliest provable one, and "none" means
    // that none was ever provable.
    if (!m.lacked) expect(v.winners === 1 << m.n ? undefined : v.eventAt).toBe(m.earliestProvable);
    return { void: false, lacked: false, outcome: v.winners === 1 << m.n ? "none" : "touch" };
  }
  expect([cake.state, cake.winners]).toEqual([2, 0]);
  expect(v.reasons.map((x) => REASON[x])).toContain(cake.void_reason);
  const people = r.bakers.map((b) => b.address);
  await closeOut(w, at, r.bakers, false, { lapse: true });
  for (let i = 0; i < people.length; i++) expect(balance(w, people[i]!)).toBe(r.start[i]!);
  return { void: true, lacked: false, outcome: NAME[cake.void_reason as number]! };
}

/** The stage-2 case: an earlier provable touch came after the book closed; stage 1 finds it, stage 2 voids, every wallet is back. */
export async function stageTwo(r: Run) {
  const { w, at, m, opens } = r;
  const lacked = m.lacked!;
  expect(lacked.minute < (m.best[lacked.s] ?? r.deadline + 1n)).toBe(true);
  expectOk(await send(w, [await potContestIx(w.team, at.pot, 1)]));
  const page: Awaited<ReturnType<typeof proofsAt>> = [];
  for (let i = 0; i < m.n; i++) {
    const feed = r.feeds[i]!;
    if (r.percent && m.base[i]) page.push(...(await proofsAt(w, opens, [[FIXTURE[feed], LIVE[feed]]])));
    if (m.best[i] !== undefined)
      page.push(...(await proofsAt(w, m.best[i]!, [[FIXTURE[feed], priceFor(r.percent, feed, true)]])));
  }
  const feed = r.feeds[lacked.s]!;
  page.push(...(await proofsAt(w, lacked.minute, [[FIXTURE[feed], priceFor(r.percent, feed, true)]])));
  expectOk(await send(w, [await potRereadIx(at, page)]));
  expect([readPot(w, at.pot).contest_state, readPot(w, at.pot).stage_one_result]).toEqual([2, 2]);
  expectOk(await send(w, [await potDecideIx(w.admin, at.pot, P.ContestDecision.Void, P.VoidReason.MissedWindow)]));
  const people = r.bakers.map((b) => b.address);
  await settleAll(w, at, people, { payer: readPot(w, at.pot).payer });
  for (let i = 0; i < people.length; i++) expect(balance(w, people[i]!)).toBe(r.start[i]!);
}

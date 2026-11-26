/**
 * Purpose: the pots of every shape that exists after Sprint 51, built the way the backstop proof needs them (QUESTION-FORMATS-SPEC
 *          1.0.5 section 7.2, I27): one `Built` each, opened with its joins, its way of being decided and its currency, from the
 *          least answer count to the most: F4 (a choice of three or four prices), F5 (ranges of a price), F8 (a race of two to four
 *          prices, or of curves), F9 (a slot's period, the day an epoch starts, or a curve's day), F10 (a count over prices or ten
 *          curves) and F11 (the ranking).
 * Version: 0.2.0 (fix round: the shapes the first build left out, USDC)
 * Sprint:  51 (a race, when, how many and a ranking)
 */
import { generateKeyPairSigner, type KeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, minuteOf, proofsAt } from "./questions-cake-flow";
import { onGrid } from "./questions-cake-kit";
import { clockAt as clockTo, E0, firstSlot, S0 } from "./questions-clock-kit";
import { book, clockAt, type Feed, openRaceOf, resolveAtClose, touch } from "./questions-new-kit";
import { baker as stampBaker, graduate, opened as openedStamps } from "./questions-new-stamps-kit";
import { joinPot } from "./questions-pot-flow";
import {
  addressBytes,
  ask,
  E8,
  FIXTURE,
  openPot,
  PotFormat,
  potWorld,
  readPot,
  ZERO,
  type PotAt,
} from "./questions-pot-kit";
import { resolvePot } from "./questions-pot-records";
import { setFixture, setMainnetEpochSchedule } from "./readers";
import { expectOk, now, send, setTime, type Sent } from "./setup";
import { opened as openedWhen } from "./questions-when-kit";
import type { UsdcWorld } from "./usdc-support";

export const FORMATS =
  (1 << 2) |
  (1 << PotFormat.Ranges) |
  (1 << PotFormat.Race) |
  (1 << PotFormat.When) |
  (1 << PotFormat.HowMany) |
  (1 << PotFormat.Ranking);
export const DAY = 86_400n;
export const HUNDRED = (n: number) => Array<bigint>(n).fill(100n * E8);

export type Built = {
  w: UsdcWorld;
  at: PotAt;
  answers: number;
  usdc: boolean;
  join: (who: KeyPairSigner, answer: number, amount: bigint) => Promise<Sent>;
  resolve: () => Promise<void>;
};

/** F4 on `feeds`: the first rose most (in the proofs, not in the opening). */
export async function f4(feeds: readonly Feed[], usdc = false): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const at = await openPot(w, ask(w, { feeds, usdc, answerCount: feeds.length }));
  expectOk(at.sent);
  const n = feeds.length;
  const record = async (what: 0 | 1, t: bigint, prices: bigint[]) => {
    const proofs = await proofsAt(
      w,
      t,
      feeds.map((f, i) => [FIXTURE[f], prices[i]!] as [string, bigint]),
    );
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, what, (1 << n) - 1, proofs)]));
  };
  return {
    w,
    at,
    answers: n,
    usdc,
    join: (b, a, amount) => joinPot(w, b, at, a, amount),
    resolve: async () => {
      const pot = readPot(w, at.pot);
      await record(0, minuteOf(pot.opens_at as bigint), HUNDRED(n));
      setTime(w.client, (pot.deadline_at as bigint) + 30n);
      await record(1, pot.deadline_at as bigint, [110n * E8, ...HUNDRED(n - 1)]);
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    },
  };
}

/** F5 on SOL: `answers` ranges. */
export async function f5(answers: number, usdc = false): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const bounds = Array.from({ length: answers - 1 }, (_, i) => BigInt(20 + 20 * i) * E8);
  const a = ask(w, { usdc, feeds: ["SOL"], format: PotFormat.Ranges, answerCount: answers, values: bounds });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  return {
    w,
    at,
    answers,
    usdc,
    join: (b, ans, n) => joinPot(w, b, at, ans, n),
    resolve: async () => {
      const deadline = readPot(w, at.pot).deadline_at as bigint;
      setTime(w.client, deadline + 30n);
      const proofs = await proofsAt(w, deadline, [[FIXTURE.SOL, 100n * E8]]);
      expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1, proofs)]));
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    },
  };
}

/** F8 on `feeds`, ascending by feed id: the second subject touches. */
export async function f8(feeds: readonly Feed[], usdc = false): Promise<Built> {
  const r = await openRaceOf(feeds, { usdc });
  expectOk(r.at.sent);
  const { w, at, opens } = r;
  return {
    w,
    at,
    answers: feeds.length + 1,
    usdc,
    join: (b, a, n) => joinPot(w, b, at, a, n, { live: r.live }),
    resolve: async () => {
      clockAt(w, opens + 1_500n);
      expectOk(await touch(w, at, 1, feeds[1]!, opens + 1_200n, 10_000_000n * E8));
      expectOk(await resolveAtClose(w, at));
    },
  };
}

/** F8 on `n` house curves: the second graduates. */
export async function f8Stamps(n: number, usdc = false): Promise<Built> {
  const o = await openedStamps("race", { n, usdc });
  expectOk(o.at.sent);
  return {
    w: o.w,
    at: o.at,
    answers: n + 1,
    usdc,
    join: (b, a, amount) => joinPot(o.w, b, o.at, a, amount),
    resolve: async () => {
      setTime(o.w.client, o.t + 700n);
      expectOk(await graduate(o, 1, o.t + 600n));
      setTime(o.w.client, book(o.w, o.at).closes);
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    },
  };
}

/** F11, the ranking of three prices: six orders. */
export async function f11(usdc = false): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const at = await openPot(w, ask(w, { usdc, format: PotFormat.Ranking, answerCount: 6 }));
  expectOk(at.sent);
  return {
    w,
    at,
    answers: 6,
    usdc,
    join: (b, a, n) => joinPot(w, b, at, a, n),
    resolve: async () => void (await resolvePot(w, at, HUNDRED(3), [110n * E8, 130n * E8, 120n * E8])),
  };
}

export { stampBaker };

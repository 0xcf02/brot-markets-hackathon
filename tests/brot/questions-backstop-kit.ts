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
const DAY = 86_400n;
const HUNDRED = (n: number) => Array<bigint>(n).fill(100n * E8);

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

/** F9 on a slot of the Clock: `answers` periods (the last is "not by the deadline"). */
export async function f9(answers: number, usdc = false): Promise<Built> {
  const w = await potWorld({ formats: FORMATS, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockTo(w, { slot: S0, epoch: E0, unix: t, start: s0 });
  const bounds = Array.from({ length: answers - 2 }, (_, i) => t + 62_000n + 30_000n * BigInt(i));
  const slot = S0 + 300_000n;
  const a = ask(w, {
    clock: true,
    usdc,
    format: PotFormat.When,
    answerCount: answers,
    values: [...bounds, ...Array<bigint>(7 - bounds.length).fill(0n), slot],
    marks: [{ field: 0 }],
    deadlineAt: onGrid(t + 3n * DAY),
  });
  const at = await openPot(w, a);
  expectOk(at.sent);
  return {
    w,
    at,
    answers,
    usdc,
    join: (b, ans, n) => joinPot(w, b, at, ans, n),
    resolve: async () => {
      clockTo(w, { slot: slot + 3n, epoch: E0, unix: t + 100_000n, start: s0 });
      expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 4, 0b1, [], 0n)]));
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
    },
  };
}

/** F9 on the day an epoch starts (four answers). */
export async function f9Epoch(usdc = false): Promise<Built> {
  const o = await openedWhen({ epoch: true, usdc });
  expectOk(o.at.sent);
  return {
    w: o.w,
    at: o.at,
    answers: 4,
    usdc,
    join: (b, a, n) => joinPot(o.w, b, o.at, a, n),
    resolve: async () => {
      const began = o.t + 100_000n;
      clockTo(o.w, { slot: firstSlot(E0 + 1n) + 5n, epoch: E0 + 1n, unix: began + 2n, start: began });
      expectOk(await send(o.w, [cakeRecordIx(o.at.cake, o.at.pot, 4, 0b1, [], 0n)]));
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    },
  };
}

/** F9 on the day a house curve graduates (four answers). */
export async function f9Stamp(usdc = false): Promise<Built> {
  const o = await openedStamps("when", { usdc });
  expectOk(o.at.sent);
  return {
    w: o.w,
    at: o.at,
    answers: 4,
    usdc,
    join: (b, a, n) => joinPot(o.w, b, o.at, a, n),
    resolve: async () => {
      setTime(o.w.client, o.t + 3n * DAY);
      expectOk(await graduate(o, 0, o.t + 3n * DAY));
      expectOk(await send(o.w, [cakeResolveIx(o.at.cake, o.at.pot)]));
    },
  };
}

/** F10 on three prices: four count ranges. */
export async function f10Prices(usdc = false): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const a = ask(w, { usdc, format: PotFormat.HowMany, answerCount: 4, values: [1n, 2n, 3n, 0n, 0n, 0n, 0n, 0n] });
  const at = await openPot(w, a);
  expectOk(at.sent);
  return {
    w,
    at,
    answers: 4,
    usdc,
    join: (b, ans, n) => joinPot(w, b, at, ans, n),
    resolve: async () => void (await resolvePot(w, at, HUNDRED(3), [110n * E8, 120n * E8, 90n * E8])),
  };
}

/** F10 on ten house curves: up to eight count ranges (seven edges). */
export async function f10Curves(answers: number, usdc = false): Promise<Built> {
  const w = await potWorld({ formats: FORMATS });
  const list = await Promise.all(Array.from({ length: 10 }, async () => (await generateKeyPairSigner()).address));
  list.sort((a, b) => Buffer.compare(addressBytes(a), addressBytes(b)));
  for (const c of list) setFixture(w.client, "dbc-pool-stage0", { at: c });
  const operator = (await generateKeyPairSigner()).address;
  const edges = Array.from({ length: answers - 1 }, (_, i) => BigInt(i + 1));
  const a = ask(w, {
    curves: list,
    usdc,
    operators: [operator, ZERO],
    format: PotFormat.HowMany,
    answerCount: answers,
    values: edges,
  });
  const at = await openPot(w, a, "house", { extra: list });
  expectOk(at.sent);
  return {
    w,
    at,
    answers,
    usdc,
    join: (b, ans, n) => joinPot(w, b, at, ans, n),
    resolve: async () => {
      setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + DAY + 1n);
      expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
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

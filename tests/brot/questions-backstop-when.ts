/**
 * Purpose: the F9 and F10 pots of the backstop proof (a slot's period, the day an epoch starts, a curve's day, a count over prices or
 *          ten curves), split out of `questions-backstop-kit.ts`, which holds the type and the other formats.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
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

import { DAY, FORMATS, HUNDRED, type Built } from "./questions-backstop-kit";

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

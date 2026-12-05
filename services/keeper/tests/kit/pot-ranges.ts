/**
 * Purpose: the keeper's F5 pots on LiteSVM (Sprint 50 pass 2, lane qs), questions 71 and 76, shared by the keeper's and the
 *          indexer's tests: 71 "where SOL closes on a date" (F5 on a Pyth price, a level: no baseline, one measure after
 *          the deadline) and 76 "a devnet epoch's average slot time" (F5 on the Clock: the baseline in epoch E, the measure
 *          in E + 1). Three bakers each (A on the first answer, B on the second, C on the third), the keeper's harness on
 *          the world, in SOL or USDC. `crossEpoch` moves the Clock as the cluster does.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { Status } from "@brot/sdk/read";

import * as P from "../../../../tests/brot/program";
import { onGrid } from "../../../../tests/brot/questions-cake-kit";
import { clockAt, E0, firstSlot } from "../../../../tests/brot/questions-clock-kit";
import { potJoinIx } from "../../../../tests/brot/questions-pot-flow";
import { ask, E8, openPot, PotFormat, potWorld, readPot } from "../../../../tests/brot/questions-pot-kit";
import { total } from "../../../../tests/brot/questions-pot-settle-kit";
import { setMainnetEpochSchedule } from "../../../../tests/brot/readers";
import { expectOk, fundedWallet, now, send, setTime } from "../../../../tests/brot/setup";
import { USD, usdcBaker } from "../../../../tests/brot/usdc-support";
import { potKeeperOn } from "./pot-keeper";

/** Three bounds, four ranges on SOL/USD: below 60, 60 to 120, 120 to 240, 240 and above (the lower bound is in). */
export const LEVEL_BOUNDS = [60n * E8, 120n * E8, 240n * E8];
/** Three bounds on the Clock, in milliseconds a slot: below 400, 400 to 500, 500 to 600, 600 and above. */
export const CLOCK_BOUNDS = [400n, 500n, 600n];
export const EPOCH_SECS = 172_800n;
export const SLOT_MS = 432_000n;

/** The bakers' stakes on answers 0, 1 and 2. */
const STAKES = [2n, 1n, 1n];

async function bakers(w: Awaited<ReturnType<typeof potWorld>>, usdc: boolean) {
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n));
  return [await baker(), await baker(), await baker()];
}

/** Opens `a`'s pot and joins the three bakers, with the keeper's harness in place before anything lands. */
async function life(
  w: Awaited<ReturnType<typeof potWorld>>,
  usdc: boolean,
  build: () => Promise<Awaited<ReturnType<typeof openPot>>>,
  keeper: Parameters<typeof potKeeperOn>[1],
  bounds: bigint[],
) {
  const k = await potKeeperOn(w, keeper);
  const people = await bakers(w, usdc);
  const wallets = [w.creator.address, ...people.map((p) => p.address)];
  const before = await total(w, wallets, [], usdc);
  const at = await build();
  expectOk(at.sent);
  const unit = usdc ? 10n * USD : P.SOL;
  for (const [i, amount] of STAKES.entries())
    expectOk(await send(w, [await potJoinIx(w, people[i]!, at, i, amount * unit)]));
  return { w, at, k, people, wallets, before, usdc, unit, bounds, accounts: [at.pot, at.vault, at.cake, at.question] };
}
export type Level = Awaited<ReturnType<typeof life>>;

/** Question 71: F5 on SOL/USD, the measure the stand-in posts at the deadline (`measure`). */
export async function openedLevel(usdc: boolean, measure: bigint) {
  const w = await potWorld({ formats: 0b1111 });
  const a = ask(w, {
    ...{ usdc, feeds: ["SOL"], format: PotFormat.Ranges },
    ...{ answerCount: LEVEL_BOUNDS.length + 1, values: LEVEL_BOUNDS },
  });
  const prices = { "pyth-sol-usd-devnet": [0n, measure] } as never;
  return life(
    w,
    usdc,
    () => openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] }),
    { prices, what: () => 1 },
    LEVEL_BOUNDS,
  );
}

/** Question 76: F5 on the Clock, epochs E0 + 1 and E0 + 2, the deadline at the start of E0 + 3 on a 400 ms pace. */
export async function openedClock(usdc: boolean) {
  const w = await potWorld({ formats: 0b1111, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockAt(w, { slot: firstSlot(E0) + 100_000n, epoch: E0, unix: t, start: s0 });
  const a = ask(w, {
    ...{ usdc, clock: true, format: PotFormat.Ranges, answerCount: CLOCK_BOUNDS.length + 1, values: CLOCK_BOUNDS },
    ...{ epochStart: E0 + 1n, epochEnd: E0 + 2n, deadlineAt: onGrid(s0 + 3n * EPOCH_SECS) },
  });
  return { ...(await life(w, usdc, () => openPot(w, a), {}, CLOCK_BOUNDS)), s0 };
}
export type ClockLife = Awaited<ReturnType<typeof openedClock>>;

/** Epoch `E0 + n` starts: its Clock, `after` seconds past `start` (the epoch's start timestamp). */
export function crossEpoch(w: Level["w"], n: bigint, start: bigint, after = 4n) {
  clockAt(w, { slot: firstSlot(E0 + n) + 10n, epoch: E0 + n, unix: start + after, start });
}

/** Past the pot's deadline by `by` seconds. */
export const pastDeadline = (l: Pick<Level, "w" | "at">, by = 30n) =>
  setTime(l.w.client, (readPot(l.w, l.at.pot).deadline_at as bigint) + by);

export const inReview = (l: Pick<Level, "w" | "at">) => readPot(l.w, l.at.pot).status === Status.InReview;

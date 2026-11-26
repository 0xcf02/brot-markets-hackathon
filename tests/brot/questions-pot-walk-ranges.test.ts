/**
 * Purpose: the seeded walk on F5 (QUESTION-FORMATS-SPEC 1.0.5 sections 6.5 and 15; Sprint 50): from a seed, a pot on a
 *          price's level in four ranges takes random joins on any range at random times (Turbo among them), a measure
 *          that falls in a random range or exactly on a bound, a stale measure, a confirm or a lapse or the 30-day
 *          backstop, tally pages of random size, and is settled and closed with I25 after every instruction and every
 *          unit at a named payee. The Clock's own walk is its test file's lifecycle. `BROT_WALK_SEEDS` sets the count (40
 *          a currency by default). Needs the SBF build. Filter: `bun test tests/ -t "pot ranges walk"`.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx, later, minuteOf, proofsAt } from "./questions-cake-flow";
import { potConfirmIx, potJoinIx } from "./questions-pot-flow";
import { ask, E8, FIXTURE, openPot, PotFormat, potWorld, readPot } from "./questions-pot-kit";
import { gone, settleAll, total } from "./questions-pot-settle-kit";
import { expectOk, fundedWallet, send, setTime } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const SEEDS = Number(process.env.BROT_WALK_SEEDS ?? 40);
const BOUNDS = [60n * E8, 120n * E8, 240n * E8];

function stream(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

async function walk(seed: number, usdc: boolean) {
  const next = stream(seed * 2 + (usdc ? 1 : 0));
  const pick = (n: number) => Math.floor(next() * n);
  const w = await potWorld({ formats: 0b1111 });
  const unit = usdc ? 10n * USD : 10n ** 9n;
  const bakers = [];
  for (let i = 0; i < 4; i++) bakers.push(await (usdc ? usdcBaker(w) : fundedWallet(w, 1_000n)));
  const wallets = [w.creator.address, ...bakers.map((b) => b.address)];
  const before = await total(w, wallets, [], usdc);
  const a = ask(w, { usdc, feeds: ["SOL"], format: PotFormat.Ranges, answerCount: 4, values: BOUNDS });
  const at = await openPot(w, a, "paid", { extra: [P.SOL_USD_ACCOUNT] });
  expectOk(at.sent);
  const close = readPot(w, at.pot).entries_close_at as bigint;
  let ops = 1;
  for (let i = pick(9); i > 0; i--) {
    const left = Number(close - 7_200n - BigInt(w.client.svm.getClock().unixTimestamp));
    if (left > 3_600) later(w, BigInt(pick(Math.floor(left / 3_600) + 1) * 3_600));
    const turbo = pick(4) === 0 ? unit : 0n;
    expectOk(await send(w, [await potJoinIx(w, bakers[pick(4)]!, at, pick(4), BigInt(1 + pick(4)) * unit, { turbo })]));
    ops++;
  }
  setTime(w.client, (readPot(w, at.pot).deadline_at as bigint) + 30n);
  // A measure in a random range, or exactly on a bound (the upper range), or a stale one.
  const onBound = pick(3) === 0;
  const price = onBound ? BOUNDS[pick(3)]! : BigInt(20 + pick(300)) * E8;
  const stale = pick(8) === 0;
  const proofs = await proofsAt(
    w,
    minuteOf(readPot(w, at.pot).deadline_at as bigint),
    [[FIXTURE.SOL, price]],
    stale ? 61n : undefined,
  );
  expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b1, proofs)]));
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  const backstop = pick(5) === 0;
  if (pick(2)) expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  else later(w, 12n * 3_600n + 1n);
  if (backstop) later(w, 30n * 86_400n + 1n);
  const log = await settleAll(
    w,
    at,
    bakers.map((b) => b.address),
    {
      page: 1 + pick(3),
      payer: w.creator.address,
      tally: backstop ? "after" : "before",
    },
  );
  ops += log.length;
  for (const account of [at.pot, at.vault, at.cake, at.question]) expect(gone(w, account)).toBe(true);
  expect(await total(w, wallets, [at.pot, at.vault, at.cake, at.question], usdc)).toEqual(before);
  return ops;
}

describe("pot ranges walk", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"}: ${SEEDS} seeded F5 lifecycles close to the last unit with I25 after every operation`, async () => {
      let ops = 0;
      for (let seed = 1; seed <= SEEDS; seed++) ops += await walk(seed, usdc);
      console.log(`pot ranges walk ${usdc ? "USDC" : "SOL"}: ${SEEDS} seeds, ${ops} operations`);
      expect(ops > SEEDS * 5).toBe(true);
    }, 600_000);
  }
});

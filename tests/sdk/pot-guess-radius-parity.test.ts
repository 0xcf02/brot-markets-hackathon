/**
 * Purpose: the keeper's claim held to the binary (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 52's fix round, red team M8, coordinator M5,
 *          differential M3): on random typed-guess pots in LiteSVM the radius the SDK claims (`rightGuessRadius` over each wallet's
 *          total stake and the pot's count minimum, rule CN) is confirmed by the program in ONE pass (`guess_state` 3, pass 1, the radius equal), and each entry's `weighted`
 *          on the chain equals the mirror's. The pots: 2 to 10 wallets, joins at the opening, the knee, one second either side of it and the
 *          last seconds, several joins a wallet, odd amounts, Turbo, a voucher's join, guesses crowded so that distances tie on both sides of the
 *          value, in SOL and in USDC, on a 101-point grid and on a 2^20-point one; plus a boundary tie by construction and a pot with no entry
 *          (weighted total zero: radius 0, confirmed at once). A weighted amount of 1 is not reachable in a pot (the entry minimum times the
 *          lowest weight is far above 1), so it is held by the vectors only. Needs the SBF build. Filter: `bun test tests/ -t "the claimed radius"`.
 * Version: 0.2.0 (Sprint 53: rule CN counts wallets; 0.1.0, adopted from the red team's rt-radius-parity.test.ts)
 * Sprint:  52 (lane qw, fix round); 53
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";

import { entriesOfGuess, GRID, guessOpened, place, resolveGuess, tallyAll } from "../brot/questions-guess-kit";
import { joinPot, potConfirmIx, potVoucherJoinIx } from "../brot/questions-pot-flow";
import { E8, readPot, readPotEntry } from "../brot/questions-pot-kit";
import { expectOk, fundedWallet, send, setTime } from "../brot/setup";
import { usdcBaker } from "../brot/usdc-support";
import { load } from "../brot/vouchers";
import * as P from "../brot/program";

const rng = (seed: number) => {
  let s = BigInt(seed) * 6364136223846793005n + 1442695040888963407n;
  return (n: number) => {
    s = (s * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
    return Number((s >> 11n) % BigInt(n));
  };
};

type Joined = { amount: bigint; joinedAt: bigint };
const BIG = { min: 90n * E8, max: 90n * E8 + 1_048_575n, step: 1n };
const SHAPES = [
  { grid: GRID, around: 96n * E8, unit: E8 },
  { grid: BIG, around: 90n * E8 + 40n, unit: 1n },
] as const;

async function one(seed: number, usdc: boolean, shape: (typeof SHAPES)[number]) {
  const r = rng(seed);
  const { w, at } = await guessOpened(usdc, shape.grid);
  const pot0 = readPot(w, at.pot);
  const [opens, close] = [pot0.opens_at as bigint, pot0.entries_close_at as bigint];
  const knee = opens + (close - opens) / 2n;
  const min = pot0.min_entry_lamports as bigint;
  const n = 2 + r(9);
  const bakers: Awaited<ReturnType<typeof fundedWallet>>[] = [];
  for (let i = 0; i < n; i++) bakers.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
  // Guesses crowded near the value so that distances tie on both sides of it.
  const guess = bakers.map(() => shape.around + BigInt(r(9)) * shape.unit);
  const joins: Joined[][] = bakers.map(() => []);
  // A voucher's join (SOL only): one wallet holds a voucher that joins once, at a random time, with the whole voucher.
  const voucherHolder = !usdc && r(2) === 0 ? r(n) : -1;
  if (voucherHolder >= 0) expectOk(await load(w, w.voucherAuthority, bakers[voucherHolder]!.address, P.SOL));
  let voucherDone = false;
  const times = [opens, opens + 1n, knee - 1n, knee, knee + 1n, knee + 2n, close - 3_600n, close - 2n, close - 1n];
  const planned: bigint[] = [];
  for (let k = 0; k < 3 * n; k++)
    planned.push(r(3) === 0 ? times[r(times.length)]! : opens + BigInt(r(Number(close - opens))));
  planned.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  let turbos = 0;
  let vouchers = 0;
  for (const t of planned) {
    setTime(w.client, t);
    const i = r(n);
    if (i === voucherHolder && !voucherDone && r(3) === 0) {
      const sent = await send(w, [
        await potVoucherJoinIx(w, bakers[i]!, at, 0, w.voucherAuthority.address, { guess: guess[i]! }),
      ]);
      if (sent.ok) {
        joins[i]!.push({ amount: P.SOL, joinedAt: t });
        voucherDone = true;
        vouchers++;
      }
      continue;
    }
    // Amounts from the pot's minimum up, with odd units so the floors bite.
    const amount = min + BigInt(r(4) === 0 ? 0 : r(usdc ? 2_000_000 : 2_000_000_000)) + BigInt(r(7));
    const turbo = r(5) === 0;
    const sent = turbo
      ? await joinPot(w, bakers[i]!, at, 0, amount, { guess: guess[i]!, turbo: amount })
      : await place(w, bakers[i]!, at, guess[i]!, amount);
    if (sent.ok) {
      joins[i]!.push({ amount, joinedAt: t });
      if (turbo) turbos++;
    }
  }
  const live = bakers.map((_, i) => i).filter((i) => joins[i]!.length > 0);
  if (live.length === 0) return null;
  const weights = live.map((i) => R.guessEntryWeighted(joins[i]!, opens, close));
  // Rule CN (Sprint 53): the radius counts WALLETS, a wallet counting once its total stake reaches the pot's minimum (written at the opening).
  const stakes = live.map((i) => ({ guess: guess[i]!, amount: joins[i]!.reduce((a, j) => a + j.amount, 0n) }));
  const countMin = pot0.guess_count_min as bigint;
  // The measured value on or off the grid, sometimes exactly between two guesses.
  const measured = shape.around + BigInt(r(11)) * shape.unit + (r(2) === 0 ? 0n : shape.unit / 2n);
  const claim = R.rightGuessRadius(stakes, measured, countMin);
  expectOk(await resolveGuess(w, at, measured, claim));
  const entries = await entriesOfGuess(
    w,
    at,
    live.map((i) => bakers[i]!.address),
  );
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  await tallyAll(w, at, entries);
  const pot = readPot(w, at.pot);
  // The program's own weighted figures against the mirror's.
  const chainWeighted = entries.map((e) => readPotEntry(w, e.entry).weighted as bigint);
  return {
    seed,
    usdc,
    n: live.length,
    joins: joins.reduce((a, j) => a + j.length, 0),
    turbos,
    vouchers,
    claim,
    state: pot.guess_state,
    confirmed: pot.guess.radius_confirmed,
    pass: pot.guess.pass,
    weightedEqual: chainWeighted.every((v, k) => v === weights[k]!),
    amountEqual: entries.every((e, k) => readPotEntry(w, e.entry).amount === stakes[k]!.amount),
    countMinEqual: countMin === R.guessCountMinOf(min),
    mirror: weights,
    chain: chainWeighted,
  };
}

describe("the claimed radius against the binary", () => {
  test("the SDK's claim is confirmed in one pass on random pots, in SOL and in USDC, on a small and a 2^20-point grid", async () => {
    const bad: unknown[] = [];
    const seen = { pots: 0, joins: 0, turbos: 0, vouchers: 0 };
    for (const [k, [usdc, shape]] of (
      [
        [false, SHAPES[0]],
        [false, SHAPES[1]],
        [true, SHAPES[0]],
        [true, SHAPES[1]],
      ] as const
    ).entries()) {
      for (let seed = 1 + 100 * k; seed <= 100 * k + 8; seed++) {
        const got = await one(seed, usdc, shape);
        if (!got) continue;
        seen.pots++;
        seen.joins += got.joins;
        seen.turbos += got.turbos;
        seen.vouchers += got.vouchers;
        const ok =
          got.state === 3 &&
          got.confirmed === got.claim &&
          got.pass === 1 &&
          got.weightedEqual &&
          got.amountEqual &&
          got.countMinEqual;
        if (!ok) bad.push(JSON.stringify(got, (_, v) => (typeof v === "bigint" ? String(v) : v)));
      }
    }
    expect(seen.pots).toBeGreaterThan(24);
    expect(seen.turbos).toBeGreaterThan(0);
    expect(bad).toEqual([]);
  }, 900_000);

  test("a boundary tie by construction: two guesses at the same distance on either side, equal money at the same time, both win", async () => {
    const { w, at } = await guessOpened(false);
    const [a, b, c] = [await fundedWallet(w, 100n), await fundedWallet(w, 100n), await fundedWallet(w, 100n)];
    const pot = readPot(w, at.pot);
    const opens = pot.opens_at as bigint;
    const close = pot.entries_close_at as bigint;
    setTime(w.client, opens + 5n);
    expectOk(await place(w, a, at, 98n * E8, P.SOL));
    expectOk(await place(w, b, at, 102n * E8, P.SOL));
    expectOk(await place(w, c, at, 140n * E8, P.SOL));
    const stakes = [
      { guess: 98n * E8, amount: P.SOL },
      { guess: 102n * E8, amount: P.SOL },
      { guess: 140n * E8, amount: P.SOL },
    ];
    const claim = R.rightGuessRadius(stakes, 100n * E8, pot.guess_count_min as bigint);
    expect(claim).toBe(2n * E8);
    expectOk(await resolveGuess(w, at, 100n * E8, claim));
    const entries = await entriesOfGuess(w, at, [a.address, b.address, c.address]);
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    await tallyAll(w, at, entries);
    const after = readPot(w, at.pot);
    expect([after.guess_state, after.guess.radius_confirmed, after.guess.pass]).toEqual([3, claim, 1]);
    // Both tied guesses are inside; the far one is not.
    const flags = entries.map((e) => (readPotEntry(w, e.entry).flags as number) & 4);
    expect(flags).toEqual([4, 4, 0]);
  }, 300_000);

  test("a pot with no entry has a zero weighted total: the claim is 0 and the program takes it", async () => {
    const { w, at } = await guessOpened(false);
    expect(R.rightGuessRadius([], 100n * E8, 0n)).toBe(0n);
    expectOk(await resolveGuess(w, at, 100n * E8, 0n));
  });
});

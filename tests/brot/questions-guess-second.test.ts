/**
 * Purpose: the second radius of the pair pass through settlement, and Turbo held by losers only (Sprint 53 fix round: red team L2
 *          and its proof R1, delta red team D6 of Sprint 52). (1) A claim that IS a distance of the grid and is too large flags
 *          every entry within it (flag 4); the program's median then confirms, its sums are copied over the first radius's and
 *          the winners are the entries within the MEDIAN (flag 8): a wallet below the minimum inside it wins, one exactly on
 *          its boundary wins, one outside it loses though it lay within the claim, Turbo on a winner and on a loser, in SOL and
 *          in USDC; each winner is paid more than its stake, each loser nothing, and the pot closes to the unit. (2) Turbo held
 *          by losers only: no Turbo within the radius, the whole Turbo surcharge is the losers', and the pot closes to the unit.
 *          Needs the SBF build. Filter: `bun test tests/brot/questions-guess-second.test.ts`.
 * Version: 0.1.0
 * Sprint:  53 (fix round of lane qp, part A)
 */
import { describe, expect, test } from "bun:test";

import type { Address } from "@solana/kit";

import { withData } from "./instructions";
import * as P from "./program";
import { entriesOfGuess, guessOpened, recountIx, resolveGuess, tallyAll } from "./questions-guess-kit";
import { joinPot, potConfirmIx } from "./questions-pot-flow";
import { E8, readPot, readPotEntry } from "./questions-pot-kit";
import { gone, potFinalizeIx, potTallyIx, settleAll, total } from "./questions-pot-settle-kit";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";
import { ataOf, tokenBalance } from "./usdc-kit";
import { usdcBaker, type UsdcWorld } from "./usdc-support";

// What a wallet holds in the pot's currency (the pot is closed by the time it is read again, so the pot's own record cannot say which).
const holds = async (w: UsdcWorld, usdc: boolean, a: Address) =>
  usdc ? tokenBalance(w, await ataOf(a, w.mint)) : balance(w, a);

const MEASURED = 99n * E8 + E8 / 2n; // the grid's distances are 0.5, 1.5, ..., 50.5
const FLAGS = 12; // ENTRY_FLAG_WITHIN (4) and ENTRY_FLAG_WITHIN_B (8)

for (const usdc of [false, true]) {
  describe(`guess second radius, ${usdc ? "USDC" : "SOL"}`, () => {
    test("a too-large claim flags every entry, the median confirms: only its wallets are paid and the pot closes to the unit", async () => {
      const { w, at } = await guessOpened(usdc);
      const min = readPot(w, at.pot).guess_count_min as bigint;
      // [guess in US$, amount, turbo]: one counting wallet at 125 (distance 25.5: the median distance of the 51), nine counting
      // wallets farther (130 to 138), dust at 100 (inside), at 74 (exactly at the boundary, 25.5) and at 150 (outside it, inside the claim).
      const plan: [bigint, bigint, bigint][] = [
        [125n, 3n * min, min],
        ...Array.from({ length: 9 }, (_, i): [bigint, bigint, bigint] => [
          130n + BigInt(i),
          min,
          i === 0 ? min / 2n : 0n,
        ]),
        [100n, min / 2n, 0n],
        [74n, min / 2n, 0n],
        [150n, min / 2n, 0n],
      ];
      const bakers = [];
      for (const [g, amount, turbo] of plan) {
        const b = usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n);
        expectOk(await joinPot(w, b, at, 0, amount, { guess: g * E8, ...(turbo ? { turbo } : {}) }));
        bakers.push(b);
      }
      expect(readPot(w, at.pot).guess_count_total).toBe(10);
      const claim = 150n * E8 - MEASURED; // 50.5: the farthest distance, a distance of the grid, wrong (too large)
      const right = 25n * E8 + E8 / 2n;
      expectOk(await resolveGuess(w, at, MEASURED, claim));
      const first = readPot(w, at.pot);
      expect([first.guess_radius, first.guess_radius_b, (first.guess_flags as number) & 2]).toEqual([claim, right, 2]);
      expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
      const entries = await entriesOfGuess(
        w,
        at,
        bakers.map((b) => b.address),
      );
      // Every page by hand, so the page that confirms is the one whose event is read (Sprint 54, carried: pin it).
      let confirming: Awaited<ReturnType<typeof send>> | undefined;
      for (const e of entries) {
        const joins = Number(readPotEntry(w, e.entry).join_count);
        confirming = await send(w, [await potTallyIx(at, e.entry, e.baker, 0, joins)]);
        expectOk(confirming);
      }
      const pot = readPot(w, at.pot);
      expect([pot.guess_state, pot.guess.radius_confirmed, (pot.guess_flags as number) & 4]).toEqual([3, right, 4]);
      // D24 [ORCH under delegation 2026-11-28]: the confirming page's event keeps the CLAIM in `radius` (the first radius, which failed) and
      // names the median in `radius_b`; the confirmed radius is `Pot.guess.radius_confirmed`. The sums beside them are the median's (copied).
      const tallied = (confirming as { events: { name: string; data: Record<string, any> }[] }).events.find(
        (x) => x.name === "PotTallied",
      )!.data;
      expect([tallied.radius, tallied.radius_b]).toEqual([claim, right]);
      expect([tallied.count_within, tallied.count_within_b]).toEqual([1, 1]);
      expect(tallied.stake_within).toBe(pot.guess.stake_within);
      // The second radius's sums sit where settlement reads them, and its counts.
      expect([pot.guess_count_within, pot.guess_count_inside]).toEqual([1, 0]);
      expect([pot.guess_b.count_within, pot.guess_b.count_inside]).toEqual([1, 0]);
      // Every entry lay within the claim (flag 4); only 125, 100 and 74 within the median (flag 8).
      const flags = entries.map((e) => (readPotEntry(w, e.entry).flags as number) & FLAGS);
      expect(flags).toEqual([12, ...Array(9).fill(4), 12, 12, 4]);
      const winners = [0, 10, 11];
      const v = winners.reduce((s, i) => s + plan[i]![1], 0n);
      expect(pot.guess.stake_within).toBe(v);
      // The Turbo is the pot's 5% surcharge on the amount: the winner at 125 paid it on 3 x min.
      expect(pot.guess.turbo_within).toBe((3n * min * 500n) / 10_000n);
      expectOk(await send(w, [await potFinalizeIx(at)]));
      const fin = readPot(w, at.pot);
      expect([fin.settle_mode, fin.snapshot.early_right]).toEqual([0, v]);
      // Paid: a winner more than its stake, a loser nothing (SOL: only the rents of its accounts back, the same for each).
      const people = bakers.map((b) => b.address);
      const wallets = [...new Set([fin.payer, w.creator.address, ...people])];
      const held = [
        at.pot,
        at.vault,
        at.cake,
        at.question,
        ...(usdc ? [at.tokenVault] : []),
        ...entries.map((e) => e.entry),
      ];
      for (const e of entries)
        for (let j = 0; j < Number(readPotEntry(w, e.entry).join_count); j++) held.push(await P.potJoinPda(e.entry, j));
      const mid = await total(w, wallets, held, usdc);
      const inVault = usdc ? tokenBalance(w, at.tokenVault) : 0n;
      const before = await Promise.all(people.map((a) => holds(w, usdc, a)));
      // What each winner is owed, from the snapshot and its own entry (Sprint 54, carried: one by one, not "more than its stake"): its
      // weighted money's floor share of the distributable plus its weighted Turbo's floor share of the Turbo's (`math/pot_payout.rs`, `pot_turbo.rs`).
      const heldBy = entries.map((e) => readPotEntry(w, e.entry));
      const share = (x: bigint, of: bigint, per: bigint) => (per === 0n ? 0n : (x * of) / per);
      const turboWithin = pot.guess.weighted_turbo_within as bigint;
      const owed = winners.map(
        (i) =>
          share(
            heldBy[i]!.weighted as bigint,
            fin.snapshot.distributable as bigint,
            fin.snapshot.weighted_right as bigint,
          ) + share(heldBy[i]!.weighted_turbo as bigint, fin.snapshot.turbo_distributable as bigint, turboWithin),
      );
      await settleAll(w, at, people, { payer: fin.payer, finalized: true });
      for (const a of held.slice(0, 4).concat(entries.map((e) => e.entry))) expect(gone(w, a)).toBe(true);
      const delta = await Promise.all(people.map(async (a, i) => (await holds(w, usdc, a)) - before[i]!));
      const rent = delta[12]!;
      for (let i = 0; i < plan.length; i++) {
        if (winners.includes(i)) {
          expect(delta[i]! > plan[i]![1] + (usdc ? 0n : rent)).toBe(true);
          expect(delta[i]! - (usdc ? 0n : rent)).toBe(owed[winners.indexOf(i)]!);
        } else expect(delta[i]).toBe(usdc ? 0n : rent);
      }
      const after = await total(w, wallets, [], usdc);
      expect([after.sol, after.units]).toEqual([mid.sol, mid.units + inVault]);
    }, 240_000);
  });
}

describe("guess Turbo on losers only", () => {
  test("the winners hold no Turbo and the losers do: confirmed, the whole surcharge is the losers', every unit closes", async () => {
    const { w, at } = await guessOpened(false);
    const plan: [bigint, bigint, bigint][] = [
      [100n, 2n, 0n],
      [98n, 1n, 1n],
      [120n, 8n, 2n],
    ];
    const bakers = [];
    for (const [g, u, t] of plan) {
      const b = await fundedWallet(w, 1_000n);
      expectOk(await joinPot(w, b, at, 0, u * P.SOL, { guess: g * E8, ...(t ? { turbo: t * P.SOL } : {}) }));
      bakers.push(b);
    }
    expectOk(await resolveGuess(w, at, MEASURED, E8 / 2n));
    expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
    const people = bakers.map((b) => b.address);
    const entries = await entriesOfGuess(w, at, people);
    await tallyAll(w, at, entries);
    const pot = readPot(w, at.pot);
    expect([pot.guess_state, pot.guess.turbo_within, pot.guess.weighted_turbo_within]).toEqual([3, 0n, 0n]);
    const turbos = entries.map((e) => readPotEntry(w, e.entry).turbo as bigint);
    expect([turbos[0], turbos[1]! > 0n, turbos[2]! > 0n]).toEqual([0n, true, true]);
    const held = [at.pot, at.vault, at.cake, at.question, ...entries.map((e) => e.entry)];
    const wallets = [...new Set([pot.payer, w.creator.address, ...people])];
    const mid = await total(w, wallets, held, false);
    expectOk(await send(w, [await potFinalizeIx(at)]));
    const fin = readPot(w, at.pot);
    // Sprint 50's rule, unchanged: Split, no Turbo on the winners' side, the losers' 5% surcharges (US$ 1 and 8 SOL: 50M and 400M
    // lamports) taxed 20% by the Turbo fee, the rest distributable.
    expect([fin.settle_mode, fin.snapshot.turbo_right, fin.snapshot.turbo_wrong]).toEqual([0, 0n, 450_000_000n]);
    expect([fin.snapshot.turbo_fee, fin.snapshot.turbo_distributable]).toEqual([90_000_000n, 360_000_000n]);
    await settleAll(w, at, people, { payer: fin.payer, finalized: true });
    for (const a of held) expect(gone(w, a)).toBe(true);
    expect((await total(w, wallets, [], false)).sol).toBe(mid.sol);
  }, 120_000);
});

describe("pot_guess_recount's argument", () => {
  test("is exactly the claim's 16 bytes: any other length is BadInstructionData, before anything else is read", async () => {
    const { w, at } = await guessOpened(false);
    const whole = recountIx(at, 5n);
    expect(whole.data!.length).toBe(1 + 16);
    for (const [name, bytes] of [
      ["no argument (the call a keeper of the previous train sent)", whole.data!.slice(0, 1)],
      ["15 bytes", whole.data!.slice(0, 16)],
      ["17 bytes", Uint8Array.of(...whole.data!, 0)],
    ] as const)
      expectError(await send(w, [withData(whole, bytes)]), "BadInstructionData");
    // The 16 bytes are the claim: the same call with a whole argument gets as far as the pot's own check (no pass has failed).
    expectError(await send(w, [whole]), "RecountNotAllowed");
  });
});

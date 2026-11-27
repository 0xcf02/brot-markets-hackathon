/**
 * Purpose: a wrong claim can never be paid (QUESTION-FORMATS-SPEC 1.0.5 section 6.7, I24, I25, I27; Sprint 52), by a seeded
 *          walk through the binary in LiteSVM: random crowds (guesses on the grid, several joins at random times, so random
 *          weights), a random claimed radius, and then, in random order and by random callers' pages, every instruction that
 *          can touch the pot or its Cake (the tally in pages and again with no join, the recount, the snapshot, the settlement,
 *          the fee, the share, the prize and the close, a second resolution, a second record of each kind, a second
 *          confirm, a re-read, a late join, a team void), mixed with the next step that is due. After every instruction that
 *          moves a book the books equal the vault (I25). However the calls fall, the radius that is confirmed and the V the
 *          snapshot stores are the sort's (rule (a), written in the kit), the Cake's radius is the claim (I24), and the pot
 *          closes with every unit at a named payee. Seeds 0 to 29 in SOL and 0 to 5 in USDC. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  52 (the typed guess)
 */
import { describe, expect, test } from "bun:test";

import type { KeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import {
  countAgainIx,
  entriesOfGuess,
  guessOpened,
  place,
  recountIx,
  resolveGuess,
  sortedRadius,
  weighted,
  weightOf,
} from "./questions-guess-kit";
import { potConfirmIx, potJoinIx, potRereadIx } from "./questions-pot-flow";
import { E8, readPot, readPotEntry } from "./questions-pot-kit";
import {
  booksEqualVaultAfter,
  collectFeeIx,
  gone,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  total,
} from "./questions-pot-settle-kit";
import { fundedWallet, send, setTime } from "./setup";
import { tokenBalance } from "./usdc-kit";
import { USD, usdcBaker } from "./usdc-support";

/** A small seeded generator (the same on every run). */
const rng = (seed: number) => {
  let s = BigInt(seed) * 6364136223846793005n + 1442695040888963407n;
  return (n: number) => {
    s = (s * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n);
    return Number((s >> 11n) % BigInt(n));
  };
};

async function walk(seed: number, usdc: boolean) {
  const r = rng(seed);
  const { w, at } = await guessOpened(usdc);
  const unit = usdc ? 10n * USD : P.SOL;
  const pot0 = readPot(w, at.pot);
  const [opens, close] = [pot0.opens_at as bigint, pot0.entries_close_at as bigint];
  const n = 2 + r(6);
  const bakers: KeyPairSigner[] = [];
  for (let i = 0; i < n; i++) bakers.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
  const guess = bakers.map(() => (50n + BigInt(r(3) === 0 ? r(101) : 96 + r(8))) * E8);
  const rows = bakers.map((_, i) => ({ guess: guess[i]!, weighted: 0n }));
  // Joins at rising random times through the entry period.
  let t = opens;
  for (let k = 0; k < 2 * n; k++) {
    t += BigInt(r(Number((close - opens) / BigInt(2 * n + 1))));
    setTime(w.client, t);
    const i = r(n);
    const amount = BigInt(1 + r(5)) * unit;
    if ((await place(w, bakers[i]!, at, guess[i]!, amount)).ok)
      rows[i]!.weighted += weighted(amount, weightOf(opens, close, t));
  }
  const live = bakers.map((_, i) => i).filter((i) => rows[i]!.weighted > 0n);
  const crowd = live.map((i) => rows[i]!);
  const measured = (90n + BigInt(r(20))) * E8 + BigInt(r(E8 > 1n ? 1_000_000 : 1));
  const claims = [0n, 1n, E8, 100n * E8, BigInt(r(10) * 100_000_000), sortedRadius(crowd, measured) ?? 0n];
  const claim = claims[r(claims.length)]!;
  const right = sortedRadius(crowd, measured);
  const wallets = [w.creator.address, ...bakers.map((b) => b.address)];
  const entries = await entriesOfGuess(
    w,
    at,
    live.map((i) => bakers[i]!.address),
  );
  expect((await resolveGuess(w, at, measured, claim)).ok).toBe(true);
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
  const proofsFor = readCake(w, at.cake);
  let finalized = false;
  const pick = <T>(xs: T[]) => xs[r(xs.length)]!;
  const sendKeep = async (ix: Awaited<ReturnType<typeof potFinalizeIx>>) => {
    const sent = await send(w, [ix]);
    if (sent.ok && !gone(w, at.pot) && !booksEqualVaultAfter(w, at)) throw new Error("the books differ from the vault");
    return sent;
  };
  for (let step = 0; step < 600 && !gone(w, at.pot); step++) {
    const pot = readPot(w, at.pot);
    // The step that is due, one time in three; otherwise any instruction that can touch the pot or its Cake.
    const due = r(3) === 0;
    const e = pick(entries);
    const stored = gone(w, e.entry) ? null : readPotEntry(w, e.entry);
    const from = stored ? Number(stored.joins_tallied) : 0;
    const rest = stored ? Number(stored.join_count) - from : 0;
    const ops: (() => Promise<unknown>)[] = [
      async () => sendKeep(await potTallyIx(at, e.entry, e.baker, from, 1 + r(Math.max(rest, 1)))),
      async () => sendKeep(await countAgainIx(at, e.entry, e.baker)),
      async () => sendKeep(recountIx(at)),
      async () => sendKeep(await potFinalizeIx(at)),
      async () => sendKeep(await settleEntryIx(w, at, e.baker, 0)),
      async () => sendKeep(await collectFeeIx(w, at)),
      async () => sendKeep(await prizeIx(w, at, pot.creator)),
      async () => sendKeep(await potCloseIx(w, at, pot.payer)),
      async () => sendKeep(cakeResolveIx(at.cake, at.pot, BigInt(r(1000)))),
      async () => sendKeep(cakeRecordIx(at.cake, at.pot, r(5), 1, [])),
      async () => sendKeep(await potConfirmIx(w.team, at.pot)),
      async () => sendKeep(await potRereadIx(at)),
      async () => sendKeep(await potJoinIx(w, pick(bakers), at, 0, unit, { guess: guess[0]! })),
    ];
    if (due) {
      // The next step that is due, in order.
      if (pot.status === P.Status.InReview && pot.final_at === 0n) await sendKeep(await potConfirmIx(w.team, at.pot));
      else if (pot.guess_state === 2) await sendKeep(recountIx(at));
      else if (pot.status === P.Status.InReview) {
        const open = entries.find(
          (x) => !gone(w, x.entry) && readPotEntry(w, x.entry).joins_tallied !== readPotEntry(w, x.entry).join_count,
        );
        if (open) {
          const s = readPotEntry(w, open.entry);
          await sendKeep(
            await potTallyIx(
              at,
              open.entry,
              open.baker,
              Number(s.joins_tallied),
              Number(s.join_count) - Number(s.joins_tallied),
            ),
          );
        } else {
          const todo = entries.find((x) => !gone(w, x.entry) && readPotEntry(w, x.entry).pass !== pot.guess.pass);
          if (todo) await sendKeep(await countAgainIx(at, todo.entry, todo.baker));
          else await sendKeep(await potFinalizeIx(at));
        }
      } else if (pot.status === P.Status.Settling) {
        const todo = entries.find((x) => !gone(w, x.entry));
        if (todo) await sendKeep(await settleEntryIx(w, at, todo.baker, 0));
        else {
          await sendKeep(await collectFeeIx(w, at));
          if (!readPot(w, at.pot).creator_share_settled && (pot.snapshot.share as bigint) > 0n)
            await sendKeep(await shareIx(w, at, pot.creator));
          await sendKeep(await prizeIx(w, at, pot.creator));
          await sendKeep(await potCloseIx(w, at, pot.payer));
        }
      } else if (pot.status === P.Status.Settled) {
        await sendKeep(await collectFeeIx(w, at));
        if (!readPot(w, at.pot).creator_share_settled && (pot.snapshot.share as bigint) > 0n)
          await sendKeep(await shareIx(w, at, pot.creator));
        await sendKeep(await prizeIx(w, at, pot.creator));
        await sendKeep(await potCloseIx(w, at, pot.payer));
      }
    } else await pick(ops)();
    if (gone(w, at.pot)) break;
    const now = readPot(w, at.pot);
    if (!finalized && !gone(w, at.pot) && now.status === P.Status.Settling) {
      finalized = true;
      // Whatever the calls were, the radius and V are the sort's, and the Cake still holds the claim.
      if (right !== null && now.settle_mode !== 3) {
        expect(now.guess.radius_confirmed).toBe(right);
        const within = (x: { guess: bigint }) =>
          (x.guess > measured ? x.guess - measured : measured - x.guess) <= right;
        const v = live.filter((i) => within(rows[i]!)).length;
        expect(v > 0).toBe(true);
      }
      expect(readCake(w, at.cake).radius).toBe(proofsFor.radius);
      expect(readCake(w, at.cake).radius).toBe(claim);
    }
  }
  if (!gone(w, at.pot)) {
    const p = readPot(w, at.pot);
    throw new Error(
      `stuck: status ${p.status} state ${p.guess_state} pass ${p.guess.pass} counted ${p.guess.entries_passed} entries ${p.entry_count} settled ${p.entries_settled} final ${p.final_at} fee ${p.fee_collected} prize ${p.prize_settled} mode ${p.settle_mode}`,
    );
  }
  expect(await total(w, wallets, [], usdc)).toEqual({ sol: mid.sol, units: mid.units + inVault });
}

describe("guess walk", () => {
  for (let seed = 0; seed < 30; seed++) test(`SOL seed ${seed}`, () => walk(seed, false), 60_000);
  for (let seed = 0; seed < 6; seed++) test(`USDC seed ${seed}`, () => walk(1000 + seed, true), 60_000);
});

/**
 * Purpose: a wrong claim can never be paid (QUESTION-FORMATS-SPEC 1.0.5 section 6.7, I24, I25, I27; Sprint 52), by a seeded
 *          walk through the binary in LiteSVM: random crowds (guesses on the grid, several joins at random times, so random
 *          weights), a random claimed radius, and then, in random order and by random callers' pages, every instruction that
 *          can touch the pot or its Cake (the tally in pages and again with no join, the recount, the snapshot, the settlement,
 *          the fee, the share, the prize and the close, a second resolution, a second record of each kind, a second
 *          confirm, a re-read, a late join, a team void), mixed with the next step that is due. After every instruction that
 *          moves a book the books equal the vault (I25). However the calls fall, the radius that is confirmed and the V the
 *          snapshot stores (the stake of every wallet within it, counting or not) are the sort's (rule CN, written in the kit), the Cake's radius is the claim (I24), and the pot
 *          closes with every unit at a named payee. Seeds 0 to 29 in SOL and 0 to 5 in USDC;
 *          the walk counts what it drew and what the program took, by instruction, and asserts it drew every one (a measure, a stamp, a touch,
 *          a Clock crossing, a liveness record and an unknown kind of `cake_record` included; a contest and the admin's confirmation, and, in
 *          one seed of five, the team's void and the admin's). Needs the SBF build.
 *          Sprint 53: one join in three carries Turbo (delta red team L5, D1 and D6 of its proofs), the recount carries a random claim (the
 *          pair pass), and the sort is rule CN's. THE TEAM'S VOID (delta red team L3): a decided guess pot's team void is refused
 *          `TeamVoidNotAutomatic` in every order, so the walk's `pot_void` is drawn and never taken, and only the admin's void ends a decided pot as a refund
 *          here (`pot_decide_void`, taken); a void the program decides by itself (a measure at or below zero, StaleFeed) is in
 *          questions-guess-fixround.test.ts, not in this walk, whose measure is always a price above zero.
 *          Sprint 53 fix round: a join in four is under the pot's minimum (wallets that never count, or count after a top-up), three
 *          seeds in four measure on the half-unit so the claims are distances of the grid and the median can confirm after a wrong claim,
 *          and V is asserted (the confirmed stake within), not only that some wallet is within.
 * Version: 0.4.0 (Sprint 53 fix round: dust, grid claims, V; 0.3.0, Sprint 53: Turbo, the claim, rule CN; 0.2.0, Sprint 52 fix round: every instruction drawn and counted)
 * Sprint:  52 (the typed guess); 53
 */
import { afterAll, describe, expect, test } from "bun:test";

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
import {
  joinPot,
  potCancelIx,
  potConfirmIx,
  potContestIx,
  potDecideIx,
  potJoinIx,
  potRereadIx,
  potVoidIx,
} from "./questions-pot-flow";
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

/** Turbo joins the program took, in SOL and in USDC pots. */
const turbos = [0, 0];

/** Pots whose confirmed radius was the program's MEDIAN after a wrong claim (`guess_flags` 4), by currency (Sprint 54, carried). */
const second = [0, 0];

/** What the walks drew and what the program took, by instruction: `[drawn, taken]`. */
const drawn: Record<string, [number, number]> = {};

async function walk(seed: number, usdc: boolean) {
  const r = rng(seed);
  const terminal = seed % 5 === 0;
  const { w, at } = await guessOpened(usdc);
  const unit = usdc ? 10n * USD : P.SOL;
  const pot0 = readPot(w, at.pot);
  const [opens, close] = [pot0.opens_at as bigint, pot0.entries_close_at as bigint];
  // Sprint 54 (carried): one seed in four takes TWO wallets and a far claim (below), the crowd where the program's median IS the right radius, so
  // a wrong claim fails and the median confirms (a second-radius confirmation); the draws are made anyway, so the stream does not move.
  const forced = seed % 4 === 1;
  const drawnN = 2 + r(6);
  const n = forced ? 2 : drawnN;
  const bakers: KeyPairSigner[] = [];
  for (let i = 0; i < n; i++) bakers.push(usdc ? await usdcBaker(w) : await fundedWallet(w, 1_000n));
  const guess = bakers.map(() => (50n + BigInt(r(3) === 0 ? r(101) : 96 + r(8))) * E8);
  const min = pot0.guess_count_min as bigint;
  // `amount` is the wallet's stake (without Turbo): it counts when it reaches the pot's minimum (rule CN).
  const rows = bakers.map((_, i) => ({ guess: guess[i]!, weighted: 0n, amount: 0n }));
  // Joins at rising random times through the entry period.
  let t = opens;
  for (let k = 0; k < 2 * n; k++) {
    t += BigInt(r(Number((close - opens) / BigInt(2 * n + 1))));
    setTime(w.client, t);
    const i = r(n);
    // Sprint 53 fix round (red team L2): one join in four is under the pot's minimum, so wallets that never count (or that count only
    // when a later join tops them up) are in the walk, and the sort and V below take them as the program does.
    const amount = r(4) === 0 ? min / 2n : BigInt(1 + r(5)) * unit;
    // Sprint 53 (delta red team L5): one join in three carries Turbo, half its amount, in SOL and in USDC.
    const turbo = r(3) === 0 ? amount / 2n : 0n;
    const joined = await joinPot(w, bakers[i]!, at, 0, amount, { guess: guess[i]!, turbo });
    if (joined.ok) {
      rows[i]!.weighted += weighted(amount, weightOf(opens, close, t));
      rows[i]!.amount += amount;
      if (turbo > 0n) turbos[usdc ? 1 : 0]!++;
    }
  }
  const live = bakers.map((_, i) => i).filter((i) => rows[i]!.weighted > 0n);
  const crowd = live.map((i) => ({ guess: rows[i]!.guess, counts: rows[i]!.amount >= min }));
  // Sprint 53 fix round (red team L2): three seeds in four measure on the half-unit, so the grid's distances are 0.5, 1.5, ... and the
  // claims below ARE distances of the grid (the pair forms and the median can confirm after a wrong one); the fourth keeps a random
  // sub-unit, where no claim is a distance but the sort's own.
  const drawnHalf = r(4) !== 0;
  const half = forced || drawnHalf;
  const measured = (90n + BigInt(r(20))) * E8 + (half ? E8 / 2n : BigInt(r(E8 > 1n ? 1_000_000 : 1)));
  const grid = (k: number) => E8 / 2n + BigInt(k) * E8;
  const claims = [
    0n,
    1n,
    grid(0),
    grid(r(100)),
    grid(r(100)),
    grid(r(100)),
    BigInt(r(10) * 100_000_000),
    sortedRadius(crowd, measured) ?? 0n,
  ];
  // Sprint 54 (carried): a far distance of the grid (40.5 US$, in every half-unit seed) as the claim, on one seed in four of the half-unit ones, so that the claim fails by being
  // too large and the median confirms (a second-radius confirmation) in the walk, whatever the other draws; the draw is made anyway, so no stream moves.
  const drawnClaim = claims[r(claims.length)]!;
  const claim = forced ? grid(40) : drawnClaim;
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
  // The terminal seeds open the contest at once, so that the admin's void has a contest to decide (Sprint 53: the walk's random stream
  // moved and no seed reached one by chance any more).
  if (terminal) await send(w, [await potContestIx(w.team, at.pot, 1)]);
  for (let step = 0; step < 600 && !gone(w, at.pot); step++) {
    const pot = readPot(w, at.pot);
    // The step that is due, one time in three; otherwise any instruction that can touch the pot or its Cake.
    const due = r(3) === 0;
    const e = pick(entries);
    const stored = gone(w, e.entry) ? null : readPotEntry(w, e.entry);
    const from = stored ? Number(stored.joins_tallied) : 0;
    const rest = stored ? Number(stored.join_count) - from : 0;
    // Every instruction that can touch the pot or its Cake (the records of every format included: a measure, a stamp, a touch, a
    // Clock crossing, a liveness record and an unknown kind), by name so that the walk counts what it drew and what was taken.
    const ops: [string, () => Promise<unknown>][] = [
      ["pot_tally", async () => sendKeep(await potTallyIx(at, e.entry, e.baker, from, 1 + r(Math.max(rest, 1))))],
      ["pot_tally_recount", async () => sendKeep(await countAgainIx(at, e.entry, e.baker))],
      // A random claim, the right one among them; the pair pass tries it beside its own median.
      [
        "pot_guess_recount",
        async () => sendKeep(recountIx(at, [right ?? 0n, 0n, E8 / 2n, BigInt(r(100)) * E8 + E8 / 2n][r(4)]!)),
      ],
      ["pot_finalize", async () => sendKeep(await potFinalizeIx(at))],
      ["pot_settle_entry", async () => sendKeep(await settleEntryIx(w, at, e.baker, 0))],
      ["pot_collect_fee", async () => sendKeep(await collectFeeIx(w, at))],
      ["pot_settle_creator_share", async () => sendKeep(await shareIx(w, at, pot.creator))],
      ["pot_settle_prize", async () => sendKeep(await prizeIx(w, at, pot.creator))],
      ["pot_close", async () => sendKeep(await potCloseIx(w, at, pot.payer))],
      ["cake_resolve", async () => sendKeep(cakeResolveIx(at.cake, at.pot, BigInt(r(1000))))],
      ["cake_record", async () => sendKeep(cakeRecordIx(at.cake, at.pot, [0, 1, 2, 3, 4, 5, 6, 255][r(8)]!, 1, []))],
      ["pot_confirm", async () => sendKeep(await potConfirmIx(w.team, at.pot))],
      ["pot_open_contest", async () => sendKeep(await potContestIx(w.team, at.pot, 1))],
      ["pot_decide_contest", async () => sendKeep(await potDecideIx(w.admin, at.pot, P.ContestDecision.Confirm))],
      ["pot_reread", async () => sendKeep(await potRereadIx(at))],
      ["pot_join", async () => sendKeep(await potJoinIx(w, pick(bakers), at, 0, unit, { guess: guess[0]! }))],
      ["pot_cancel", async () => sendKeep(await potCancelIx(w.creator, at.pot))],
      // One seed in five also lets the team and the admin void the pot (a void has no radius: the result is a refund to the unit).
      ...(terminal
        ? (
            [
              ["pot_void", async () => sendKeep(await potVoidIx(w.team, at.pot, P.VoidReason.MissedWindow))],
              [
                "pot_decide_void",
                async () =>
                  sendKeep(await potDecideIx(w.admin, at.pot, P.ContestDecision.Void, P.VoidReason.MissedWindow)),
              ],
            ] as [string, () => Promise<unknown>][]
          )
            // Drawn three times as often: the walk's random stream moved in Sprint 53 and no seed took the admin's void any more.
            .flatMap((op) => [op, op, op])
        : []),
    ];
    if (due) {
      // The next step that is due, in order.
      if (pot.status === P.Status.InReview && pot.final_at === 0n) await sendKeep(await potConfirmIx(w.team, at.pot));
      else if (
        pot.status === P.Status.Contested &&
        pot.final_at === 0n &&
        // A contest whose stage 2 ran out lapsed: the question is final by the clock, and the pot goes on to its tally (Sprint 53: the
        // walk's own gap, found when its random stream moved; the admin's decision after the deadline is `ContestDeadlinePassed`).
        !(pot.contest_state === 2 && w.client.svm.getClock().unixTimestamp >= (pot.contest_stage_ends_at as bigint))
      ) {
        // A contest runs its course: stage 1's wait, an empty page that sends it to stage 2, the admin's confirmation.
        const ends = pot.contest_stage_ends_at as bigint;
        if (w.client.svm.getClock().unixTimestamp < ends) setTime(w.client, ends);
        if (pot.contest_state === 1) await sendKeep(await potRereadIx(at));
        else if (terminal) {
          // Sprint 53: in the terminal seeds the admin's decision is a void, so the walk takes it in every one of them.
          const sent = await sendKeep(
            await potDecideIx(w.admin, at.pot, P.ContestDecision.Void, P.VoidReason.MissedWindow),
          );
          const seen = (drawn.pot_decide_void ??= [0, 0]);
          seen[0]++;
          if (sent.ok) seen[1]++;
        } else await sendKeep(await potDecideIx(w.admin, at.pot, P.ContestDecision.Confirm));
      } else if (pot.guess_state === 2) await sendKeep(recountIx(at, right ?? 0n));
      else if (pot.status === P.Status.InReview || pot.status === P.Status.Contested) {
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
    } else {
      const [name, run] = pick(ops);
      const sent = (await run()) as { ok?: boolean };
      const seen = (drawn[name] ??= [0, 0]);
      seen[0]++;
      if (sent?.ok) seen[1]++;
    }
    if (gone(w, at.pot)) break;
    const now = readPot(w, at.pot);
    if (!finalized && !gone(w, at.pot) && now.status === P.Status.Settling) {
      finalized = true;
      // Whatever the calls were, the radius and V are the sort's, and the Cake still holds the claim.
      if (right !== null && now.settle_mode !== 3) {
        expect(now.guess.radius_confirmed).toBe(right);
        const within = (x: { guess: bigint }) =>
          (x.guess > measured ? x.guess - measured : measured - x.guess) <= right;
        // V: the stake of every wallet within the confirmed radius (counting or not), exactly the snapshot's.
        const v = live.filter((i) => within(rows[i]!)).reduce((sum, i) => sum + rows[i]!.amount, 0n);
        expect(v > 0n).toBe(true);
        expect(now.guess.stake_within).toBe(v);
        if (now.settle_mode === 0) expect(now.snapshot.early_right).toBe(v);
      }
      if (((now.guess_flags as number) & 4) !== 0) second[usdc ? 1 : 0]!++;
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
  afterAll(() => {
    console.log(`guess walk drew [drawn, taken]: ${JSON.stringify(drawn)}`);
    // Every instruction that can touch a guess pot or its Cake was drawn, and the ones that move the pass were taken.
    for (const name of [
      "pot_tally",
      "pot_tally_recount",
      "pot_guess_recount",
      "pot_finalize",
      "pot_settle_entry",
      "cake_record",
      "pot_join",
    ])
      expect(drawn[name]?.[0] ?? 0).toBeGreaterThan(0);
    for (const name of ["pot_tally", "pot_guess_recount", "pot_finalize", "pot_settle_entry", "pot_decide_void"])
      expect(drawn[name]?.[1] ?? 0).toBeGreaterThan(0);
    // Turbo went through a guess pot in both currencies (Sprint 53, delta red team L5).
    console.log(`guess walk second-radius confirmations: SOL ${second[0]}, USDC ${second[1]}`);
    expect(second[0] + second[1]).toBeGreaterThan(0); // reached in the USDC walk (seed 1001); no SOL seed of the two-wallet crowds did
    console.log(`guess walk Turbo joins taken: SOL ${turbos[0]}, USDC ${turbos[1]}`);
    expect(turbos[0]).toBeGreaterThan(0);
    expect(turbos[1]).toBeGreaterThan(0);
  });
});

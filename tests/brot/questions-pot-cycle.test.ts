/**
 * Purpose: a pot from its opening to its final result, through the binary in LiteSVM, in SOL and in USDC
 *          (QUESTION-FORMATS-SPEC 1.0.5 sections 4.2, 4.3, 5.1, 5.2, 6.4, 7.1, 7.5, 7.8 and 9; the sprint's definition
 *          of done): "which rises most: BTC, SOL or ETH?" opens paid, takes joins on every answer (one wallet on
 *          two of them, one with Turbo), records its baselines and measures, resolves into review with its 12-hour
 *          window, and is confirmed; the books equal the vault after every instruction (I25), and a pot and its Cake
 *          share one contiguous `seq`. Needs the SBF build (the devnet one). Filter: `bun test tests/ -t "pot cycle"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { CakeState, Format } from "./questions-cake-kit";
import { readCake } from "./questions-cake-read";
import {
  booksEqualVault,
  entryOf,
  held,
  joinPot,
  potConfirmIx,
  recordAll,
  resolvePot,
} from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot, readPotEntry, readPotJoin, ZERO } from "./questions-pot-kit";
import { accountData, expectError, expectOk, fundedWallet, now, send, type Sent } from "./setup";
import { USD, usdcBaker } from "./usdc-support";

const seqs = (sent: Sent[]) => sent.flatMap((s) => (s.ok ? s.events.map((e) => Number(e.data.seq)) : []));

async function cycle(usdc: boolean, orderDesc: number) {
  const w = await potWorld();
  const t0 = now(w.client);
  const a = ask(w, { usdc, orderDesc });
  const o = await openPot(w, a);
  const sent: Sent[] = [expectOk(o.sent)];
  const opened = o.sent.ok ? o.sent.events[0]! : undefined;
  expect(opened?.name).toBe("PotOpened");

  const pot = readPot(w, o.pot);
  const paid = (pot.prize_lamports as bigint) + (pot.opening_fee as bigint);
  expect([pot.tag, pot.status, pot.origin, pot.tier, pot.currency, pot.answer_count]).toEqual([
    15,
    P.Status.Open,
    P.Origin.Paid,
    P.Tier.Loaf,
    usdc ? 1 : 0,
    3,
  ]);
  expect([pot.creator, pot.payer, pot.cake, pot.question]).toEqual([
    w.creator.address,
    w.creator.address,
    o.cake,
    o.question,
  ]);
  expect(pot.question_key).toEqual(o.key);
  expect(pot.opens_at).toBe(t0 - (t0 % 60n));
  expect(pot.deadline_at).toBe(a.deadlineAt);
  // A 7-day question closes entries 24 hours before its deadline (section 3.4), from the opening's minute.
  expect(pot.entries_close_at).toBe(a.deadlineAt - P.DAY);
  expect([pot.fee_bps, pot.fee_cap_bps, pot.review_window_secs]).toEqual([1_000, 500, 43_200]);
  expect([pot.contest_stage1_secs, pot.contest_stage2_secs]).toEqual([86_400, 172_800]);
  expect(usdc ? paid : pot.opening_usd).toBe(usdc ? 500n * USD : 500n);
  expect(pot.opening_brot_part).toBe(pot.opening_fee);
  expect(pot.snapshot.booked_in).toBe(paid);
  expect(pot.mint).toBe(usdc ? w.mint : ZERO);
  expect(booksEqualVault(w, o)).toBe(true);
  expect(held(w, o)).toBe(paid);
  const cake = readCake(w, o.cake);
  expect([cake.tag, cake.owner_tag, cake.owner, cake.format, cake.subject_count, cake.answer_count]).toEqual([
    14,
    15,
    o.pot,
    Format.MultipleChoice,
    3,
    3,
  ]);
  expect([cake.state, cake.flags, cake.seq, cake.payer]).toEqual([CakeState.Open, 0, 0n, w.creator.address]);
  expect(opened?.data.question_key).toEqual(o.key);
  expect(opened?.data.fee_cap_bps).toBe(500);

  // Four bakers: one on BTC, one on SOL with Turbo, one on ETH, and the first again on SOL (several answers a wallet).
  const stake = usdc ? 10n * USD : P.SOL;
  const baker = () => (usdc ? usdcBaker(w) : fundedWallet(w));
  const [b0, b1, b2] = [await baker(), await baker(), await baker()];
  sent.push(expectOk(await joinPot(w, b0, o, 0, stake)));
  expect(booksEqualVault(w, o)).toBe(true);
  sent.push(expectOk(await joinPot(w, b1, o, 1, 2n * stake, { turbo: stake })));
  expect(booksEqualVault(w, o)).toBe(true);
  sent.push(expectOk(await joinPot(w, b2, o, 2, stake)));
  sent.push(expectOk(await joinPot(w, b0, o, 1, stake)));
  sent.push(expectOk(await joinPot(w, b0, o, 1, stake)));
  expect(booksEqualVault(w, o)).toBe(true);
  const joined = readPot(w, o.pot);
  const turbo = (2n * stake * BigInt(joined.turbo_surcharge_bps)) / 10_000n;
  expect(joined.books.pool.slice(0, 4)).toEqual([stake, 4n * stake, stake, 0n]);
  expect(joined.books.turbo.slice(0, 3)).toEqual([0n, turbo, 0n]);
  expect(joined.books.weighted).toEqual(Array(8).fill(0n));
  expect([joined.entry_count, joined.join_count, joined.first_baker]).toEqual([4, 5, b0.address]);
  expect(held(w, o)).toBe(paid + 6n * stake + turbo);
  const mine = await entryOf(w, o.pot, b0.address, 1);
  const entry = readPotEntry(w, mine.entry);
  expect([entry.tag, entry.answer, entry.pot, entry.baker, entry.amount, entry.join_count]).toEqual([
    16,
    1,
    o.pot,
    b0.address,
    2n * stake,
    2,
  ]);
  const second = readPotJoin(w, await P.potJoinPda(mine.entry, 1));
  expect([second.tag, second.answer, second.entry, second.pot, second.baker, second.index, second.amount]).toEqual([
    17,
    1,
    mine.entry,
    o.pot,
    b0.address,
    1,
    stake,
  ]);
  expect(second.joined_at).toBe(now(w.client));
  // A retried join signed on the old total enters nothing (A-9).
  expectError(await joinPot(w, b0, o, 1, stake, { expected: stake }), "EntryTotalMismatch");

  // BTC +5%, SOL +10%, ETH -2%: SOL rises most (answer 1), ETH falls most (answer 2).
  const from = [60_000n * E8, 100n * E8, 3_000n * E8];
  const to = [63_000n * E8, 110n * E8, 2_940n * E8];
  const before = readPot(w, o.pot).seq as bigint;
  await resolvePot(w, o, from, to);
  const done = readPot(w, o.pot);
  const resolved = readCake(w, o.cake);
  expect([resolved.state, resolved.winners, resolved.seq]).toEqual([CakeState.Resolved, orderDesc ? 0b100 : 0b010, 0n]);
  // Two records and the resolution took the pot's numbers.
  expect(done.seq).toBe(before + 3n);
  expect([done.status, done.void_reason, done.final_at]).toEqual([P.Status.InReview, P.VoidReason.None, 0n]);
  expect(done.resolved_at).toBe(now(w.client));
  expect(done.review_ends_at).toBe(now(w.client) + 43_200n);
  expect(booksEqualVault(w, o)).toBe(true);
  // In review the pot takes no join.
  expectError(await joinPot(w, b2, o, 2, stake), "PotNotOpen");

  sent.push(expectOk(await send(w, [await potConfirmIx(w.team, o.pot)])));
  expect(readPot(w, o.pot).final_at).toBe(now(w.client));
  expectError(await send(w, [await potConfirmIx(w.team, o.pot)]), "PotAlreadyFinal");
  expect(booksEqualVault(w, o)).toBe(true);
  // The opening, five joins, [two records and the resolution], the confirm: one contiguous sequence.
  expect(seqs(sent)).toEqual([0, 1, 2, 3, 4, 5, 9]);
  expect(accountData(w, o.pot).length).toBe(1_536);
}

describe("pot cycle", () => {
  for (const usdc of [false, true]) {
    for (const orderDesc of [0, 1]) {
      const name = `${usdc ? "USDC" : "SOL"}, which ${orderDesc ? "falls" : "rises"} most`;
      test(`${name}: opens, takes joins, records, resolves into review and is confirmed`, async () => {
        await cycle(usdc, orderDesc);
      });
    }
  }
});

/**
 * Purpose: a house counter pot with a sponsor's prize, voided once by a counter that fell and was recorded (`UnreadableAccount`) and once
 *          by nobody recording inside the grace (`MissedWindow`), pays the same to every wallet and moves nothing to Brot's fee vault in
 *          either (the coordinator's optional pin of Sprint 55's fix round, item 8 of Sprint 55's carried list; D54-13). A campaign's
 *          sealed fee follows the void's class (`tests/brot/questions-counters-fell-fee.test.ts`); a pot has no sealed entry, and its
 *          sponsor's charge returns whole in both voids because the pot's Brot part returns on every void (`prizes/rules.rs`) and the
 *          only money the pot's class moves is the opening fee, which a house pot does not carry. The test fails loudly the day a
 *          house pot carries an opening fee or the Brot part starts following the class. Needs the SBF build.
 *          Filter: `bun test tests/ -t "fell pot"`.
 * Version: 0.1.0
 * Sprint:  55 (the fix round)
 */
import { describe, expect, test } from "bun:test";
import { generateKeyPairSigner } from "@solana/kit";

import * as P from "./program";
import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { readCake } from "./questions-cake-read";
import { addresses, setDamm } from "./questions-counters-kit";
import { joinPot, potAddPrizeIx, potConfirmIx } from "./questions-pot-flow";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { gone, settleAll } from "./questions-pot-settle-kit";
import { balance, expectOk, fundedWallet, send, setTime } from "./setup";

/** The house's pot on three pools, a baker on each of two answers and a sponsor's prize; then the record of a fall, or silence. */
async function voided(record: boolean) {
  const w = await potWorld({ formats: 1 << PotFormat.MultipleChoice });
  const pools = await addresses(3);
  for (const pool of pools) setDamm(w, pool, { lpA: 1_000n });
  const operator = (await generateKeyPairSigner()).address;
  const a = ask(w, {
    format: PotFormat.MultipleChoice,
    counters: pools.map((pool) => ({ pool })),
    answerCount: 4,
    operators: [operator, ZERO],
  });
  const at = await openPot(w, a, "house", { extra: pools });
  expectOk(at.sent);
  const opened = readPot(w, at.pot);
  const bakers = [await fundedWallet(w, 1_000n), await fundedWallet(w, 1_000n)];
  const held = bakers.map((b) => balance(w, b.address));
  for (const [answer, baker] of bakers.entries()) expectOk(await joinPot(w, baker, at, answer, P.SOL));
  const spent = bakers.map((b, i) => held[i]! - balance(w, b.address));
  const sponsor = await fundedWallet(w, 1_000n);
  const before = balance(w, sponsor.address);
  expectOk(await send(w, [await potAddPrizeIx(w, sponsor, at, 500n)]));
  const charged = before - balance(w, sponsor.address);
  const vault = await P.feeVaultPda();
  const feesBefore = balance(w, vault);
  if (record) {
    setTime(w.client, (opened.deadline_at as bigint) + 30n);
    setDamm(w, pools[2]!, { lpA: 999n }); // one pool fell by one: nobody can read it
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 1, 0b111, pools)]));
  } else {
    setTime(w.client, (opened.deadline_at as bigint) + 301n); // the 300 s grace lapsed with no record
  }
  expectOk(await send(w, [cakeResolveIx(at.cake, at.pot)]));
  const cake = readCake(w, at.cake);
  expectOk(await send(w, [await potConfirmIx(w.team, at.pot)]));
  const payer = readPot(w, at.pot).payer;
  const start = { bakers: bakers.map((b) => balance(w, b.address)), sponsor: balance(w, sponsor.address) };
  await settleAll(w, at, [...bakers.map((b) => b.address)], { payer, sponsors: [sponsor.address] });
  expect(gone(w, at.pot)).toBe(true);
  return {
    state: cake.state,
    reason: cake.void_reason,
    fees: [opened.opening_fee, opened.opening_brot_part],
    charged,
    spent,
    back: bakers.map((b, i) => balance(w, b.address) - start.bakers[i]!),
    sponsorBack: balance(w, sponsor.address) - start.sponsor,
    vault: balance(w, vault) - feesBefore,
  };
}

describe("fell pot: a counter that fell and nobody recording void a house pot the same way", () => {
  test("every entry and the sponsor's whole charge return identically, the opening fee is zero and the fee vault receives nothing", async () => {
    const fell = await voided(true);
    const silent = await voided(false);
    expect([fell.state, fell.reason]).toEqual([2, P.VoidReason.UnreadableAccount]);
    expect([silent.state, silent.reason]).toEqual([2, P.VoidReason.MissedWindow]);
    // A house pot opens free: no opening fee and no part of it for Brot, so the class has nothing to move.
    expect(fell.fees).toEqual([0n, 0n]);
    expect(silent.fees).toEqual([0n, 0n]);
    // Each baker gets back every lamport it paid in (the entry and the rents), in both voids.
    expect(fell.back).toEqual(fell.spent);
    expect(silent.back).toEqual(silent.spent);
    expect(silent.back).toEqual(fell.back);
    // The sponsor's whole charge, the pot part and Brot's part, comes back identically.
    expect(fell.sponsorBack).toBe(fell.charged);
    expect(silent.sponsorBack).toBe(silent.charged);
    expect(silent.charged).toBe(fell.charged);
    // Nothing reaches the fee vault from the settlement, in either.
    expect([fell.vault, silent.vault]).toEqual([0n, 0n]);
  });
});

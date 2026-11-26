/**
 * Purpose: one pot taken from its tally to its close through the SDK's own builders, each instruction read by the signed-bytes
 *          summary first (it must be trusted on the pot as the screen read it) and then landed, with every mirror held to what
 *          the program did (Sprint 50's fix round, diff audit M2): `potTake` the stored snapshot, `potOwed` each entry's
 *          payout, Turbo, one-sided fee and voucher principal, `potKept` the fee and the house's share, `potOpeningReturn` the
 *          opener's return, `potSponsorReturn` each prize, and `potVaultHeld` the vault (I25) after every step. Shared by
 *          the mode tests; the pot's mode is whatever the books and the verdict make it.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { expect } from "bun:test";
import type { Address, Instruction } from "@solana/kit";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import type { PotAt } from "../brot/questions-pot-kit";
import { entriesOf, held } from "../brot/questions-pot-settle-kit";
import { expectOk, send, type Sent, type World } from "../brot/setup";
import { raw } from "./pot-join-both";

/** The summary trusts the very instruction the SDK built, on the pot as the screen read it; then it lands. */
export async function ship(w: World, pot: Address, ix: Instruction) {
  const read = new Map([[pot as string, R.decodePot(raw(w, pot)!)]]);
  const item = T.summarizeInstructions([ix], { context: { cluster: "devnet", pots: read } }).items[0]!;
  expect([item.name, item.trusted, item.text]).toEqual([item.name, true, item.text]);
  return send(w, [ix]);
}

const event = (sent: Sent, name: string) => {
  expectOk(sent);
  return (sent as Extract<Sent, { ok: true }>).events.find((e) => e.name === name)?.data as Record<string, any>;
};

/** Walks the pot `o` (its entries by `bakers`) to its close; returns the snapshot's mode and the events seen. */
export async function walkPot(a: {
  w: World & { usdc?: Address };
  o: PotAt;
  bakers: Address[];
  sponsors: Address[];
  payer: Address;
  usdc: boolean;
}) {
  const { w, o } = a;
  const mint = a.usdc ? (w as { usdc: Address }).usdc : undefined;
  const tail = mint && { mint };
  const potNow = () => R.decodePot(raw(w, o.pot)!);
  const books = () => expect(R.potVaultHeld(potNow())).toBe(held(w as never, o));
  const entries = await entriesOf(w, o, a.bakers);
  for (const e of entries) {
    const total = R.decodePotEntry(raw(w, e.entry)!).joinCount;
    const tally = await T.buildPotTally({ pot: o.pot, baker: e.baker, answer: e.answer, from: 0, to: total });
    expectOk(await ship(w, o.pot, tally));
  }
  const cake = R.viewCake(raw(w, o.cake)!);
  const taken = R.potTake(potNow(), cake.winners, false);
  expectOk(await ship(w, o.pot, await T.buildPotFinalize({ pot: o.pot })));
  const s = potNow().snapshot;
  expect([potNow().settleMode, s.distributable, s.fee, s.share]).toEqual([
    taken.snap.mode,
    taken.snap.distributable,
    taken.snap.fee,
    taken.snap.share,
  ]);
  books();
  for (const e of entries) {
    const owed = R.potOwed(potNow(), R.decodePotEntry(raw(w, e.entry)!));
    const pay = await T.buildPotSettleEntry({ pot: o.pot, baker: e.baker, answer: e.answer, usdc: tail });
    expect(event(await ship(w, o.pot, pay), "PotEntrySettled")).toMatchObject({
      paid: owed.payout.amount,
      turbo_paid: owed.turbo,
      one_sided_fee: owed.payout.oneSidedFee,
      voucher_to_fee: owed.payout.voucherToFee,
    });
    books();
  }
  const kept = R.potKept(potNow());
  const fee = await ship(w, o.pot, await T.buildPotCollectFee({ pot: o.pot, usdc: tail }));
  expect(event(fee, "PotFeeCollected")).toMatchObject({
    fee: kept.amount,
    turbo_fee: kept.turboFee,
    opening_fee_kept: kept.opening,
    house_share: kept.houseShare,
  });
  books();
  const at = potNow();
  if (at.creatorShareSettled === 0 && at.snapshot.share > 0n && at.origin !== R.Origin.House) {
    const share = await T.buildPotSettleCreatorShare({ pot: o.pot, creator: at.creator, usdc: tail });
    expect(event(await ship(w, o.pot, share), "PotCreatorShareSettled").share).toBe(at.snapshot.share);
    books();
  }
  const back = R.potOpeningReturn(potNow());
  const prize = await T.buildPotSettlePrize({ pot: o.pot, recipient: at.creator, usdc: tail });
  expect(event(await ship(w, o.pot, prize), "PotPrizeSettled")).toMatchObject({
    amount: back.prize,
    opening_fee_returned: back.opening,
  });
  books();
  for (const sponsor of a.sponsors) {
    const now = potNow();
    const place = sponsor === now.creator ? 3 : now.sponsors.findIndex((x) => x.sponsor === sponsor);
    const owedBack = R.potSponsorReturn(now, R.potPrizeParts(now, place));
    const sent = await ship(w, o.pot, await T.buildPotSettleSponsorPrize({ pot: o.pot, sponsor, usdc: tail }));
    expect(event(sent, "PotPrizeSettled")).toMatchObject({ amount: owedBack.pot, brot_part: owedBack.brot });
    books();
  }
  const close = await T.buildPotClose({ pot: o.pot, rentPayer: a.payer, question: o.question, usdc: tail });
  expect(event(await ship(w, o.pot, close), "PotClosed")).toBeDefined();
  return { mode: taken.snap.mode, voidReason: taken.reason, kept, back };
}

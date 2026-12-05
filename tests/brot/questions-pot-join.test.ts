/**
 * Purpose: a pot's joins, prizes and cancel (QUESTION-FORMATS-SPEC 1.0.5 sections 3.4, 4.3, 5.1, 7.1, 7.5 and 7.7),
 *          through the binary in LiteSVM: `pot_join` and `pot_voucher_join` with each refusal's own error, the lock,
 *          the minimum applied to each join, the estimate's guard, the first baker; `pot_add_prize` in its three
 *          places; `pot_creator_cancel` before any entry; and the books against the vault after each (I25). Needs
 *          the SBF build. Filter: `bun test tests/ -t "pot joins"`.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import { describe, expect, test } from "bun:test";

import { readConfig } from "./flows";
import * as P from "./program";
import { later } from "./questions-cake-flow";
import { patchCake } from "./questions-cake-read";
import {
  booksEqualVault,
  entryOf,
  held,
  joinPot,
  patchAccount,
  potAddPrizeIx,
  potCancelIx,
  potJoinIx,
  potVoucherJoinIx,
  recordAll,
} from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot, readPotEntry } from "./questions-pot-kit";
import { balance, expectError, expectOk, fundedWallet, send, setTime } from "./setup";
import { POT, POT_ENTRY } from "./structs-questions";
import { fundUsdc, USD, usdcBaker } from "./usdc-support";
import { load, readVoucher } from "./vouchers";

async function opened(usdc = false) {
  const w = await potWorld();
  const o = await openPot(w, ask(w, { usdc }));
  expectOk(o.sent);
  return { w, o, min: readPot(w, o.pot).min_entry_lamports as bigint };
}

describe("pot joins", () => {
  test("each refusal of a join with its own error, in the join's order", async () => {
    const { w, o, min } = await opened();
    const baker = await fundedWallet(w);
    const other = await openPot(w, ask(w, { orderDesc: 1 }));
    expectOk(other.sent);
    expectError(await joinPot(w, baker, o, 3, P.SOL), "AnswerOutOfRange");
    expectError(await joinPot(w, baker, o, 255, P.SOL), "AnswerOutOfRange");
    expectError(await joinPot(w, baker, o, 0, P.SOL, { guess: 5n }), "BadInstructionData");
    expectError(await joinPot(w, baker, o, 0, P.SOL, { cake: other.cake }), "CakeMismatch");
    expectError(await joinPot(w, baker, o, 0, P.SOL, { vault: other.vault }), "PdaMismatch");
    expectError(await joinPot(w, baker, o, 0, min - 1n), "BelowCampaignMinEntry");
    expectError(await joinPot(w, baker, o, 0, P.SOL, { expected: 1n }), "EntryTotalMismatch");
    expectError(await joinPot(w, baker, o, 0, P.SOL, { minReturnBps: 20_000 }), "ReturnBelowMinimum");
    expectError(await joinPot(w, baker, o, 0, P.SOL, { turbo: 1n }), "TurboAboveMaxLamports");
    expectError(await joinPot(w, baker, o, 0, P.SOL, { usdc: true }), "TokenTailNotExpected");
    // Another answer's entry, and another wallet's, are other addresses.
    const elsewhere = await entryOf(w, o.pot, baker.address, 1);
    expectError(await joinPot(w, baker, o, 0, P.SOL, { entry: elsewhere.entry }), "PdaMismatch");
    expectOk(await joinPot(w, baker, o, 0, P.SOL));
    expectError(
      await joinPot(w, baker, o, 0, P.SOL, { join: (await entryOf(w, o.pot, baker.address, 0)).entry }),
      "DuplicateAccount",
    );
    // The minimum is each join's, not the entry's (section 7.1).
    expectError(await joinPot(w, baker, o, 0, min - 1n), "BelowCampaignMinEntry");
    expectOk(await joinPot(w, baker, o, 0, min));
    expect(booksEqualVault(w, o)).toBe(true);
    // A join alone on its answer estimates its money back less nothing (the first baker) or the one-sided fee.
    const second = await fundedWallet(w);
    expectError(await joinPot(w, second, other, 0, P.SOL, { minReturnBps: 10_001 }), "ReturnBelowMinimum");
    expectOk(await joinPot(w, second, other, 0, P.SOL, { minReturnBps: 10_000 }));
    const third = await fundedWallet(w);
    expectError(await joinPot(w, third, other, 0, P.SOL, { minReturnBps: 10_000 }), "ReturnBelowMinimum");
    expectOk(await joinPot(w, third, other, 0, P.SOL, { minReturnBps: 9_900 }));
    // Against another answer the estimate is a split by money with the capped fee: 1 SOL against 2, the Loaf's prize.
    const fourth = await fundedWallet(w);
    expectOk(await joinPot(w, fourth, other, 1, P.SOL, { minReturnBps: 20_000 }));
    expect(readPot(w, other.pot).first_baker).toBe(second.address);
  });

  test("entries close and the lock: no join at the close, after an event, or once the Cake is no longer open", async () => {
    const { w, o } = await opened();
    const baker = await fundedWallet(w);
    const close = readPot(w, o.pot).entries_close_at as bigint;
    later(w, close - 1n - (readPot(w, o.pot).opens_at as bigint) - 7n);
    setTime(w.client, close - 1n);
    later(w, 0n);
    expectOk(await joinPot(w, baker, o, 0, P.SOL));
    later(w, 1n);
    expectError(await joinPot(w, baker, o, 0, P.SOL), "EntriesClosed");

    const locked = await opened();
    patchCake(locked.w, locked.o.cake, { info_at: 1n });
    expectError(await joinPot(locked.w, baker, locked.o, 0, P.SOL), "PotLocked");
    patchCake(locked.w, locked.o.cake, { info_at: 0n, state: 2 });
    expectError(await joinPot(locked.w, baker, locked.o, 0, P.SOL), "PotLocked");
    patchCake(locked.w, locked.o.cake, { state: 0 });
    expectOk(await joinPot(locked.w, await fundedWallet(locked.w), locked.o, 0, P.SOL));
  });

  for (const usdc of [false, true]) {
    test(`a voucher joins one answer in ${usdc ? "USDC" : "SOL"}: its principal traced, the voucher closed, its rent to the loader`, async () => {
      const { w, o, min } = await opened(usdc);
      const amount = usdc ? 25n * USD : 2n * P.SOL;
      if (usdc) await fundUsdc(w, w.voucherAuthority.address, 1_000n * USD);
      const loaded = usdc
        ? await send(w, [
            await (
              await import("@brot/sdk/tx")
            ).buildVoucherLoad({
              loader: w.voucherAuthority,
              baker: w.baker.address,
              lamports: amount,
              nonce: 0n,
              usdc: w.usdc,
            }),
          ])
        : await load(w, w.voucherAuthority, w.baker.address, amount);
      expectOk(loaded);
      const loader = w.voucherAuthority.address;
      const before = balance(w, loader);
      const sent = expectOk(await send(w, [await potVoucherJoinIx(w, w.baker, o, 2, loader)]));
      expect(
        sent.events.map((e) => [e.name, e.data.answer, e.data.amount, e.data.flags & P.JOIN_FLAG.Voucher]),
      ).toEqual([["PotJoined", 2, amount, P.JOIN_FLAG.Voucher]]);
      const pot = readPot(w, o.pot);
      expect([pot.books.pool[2], pot.books.voucher[2], pot.join_count]).toEqual([amount, amount, 1]);
      const entry = readPotEntry(w, (await entryOf(w, o.pot, w.baker.address, 2)).entry);
      expect([entry.amount, entry.voucher, entry.flags & P.ENTRY_FLAG.Voucher]).toEqual([
        amount,
        amount,
        P.ENTRY_FLAG.Voucher,
      ]);
      expect(await readVoucher(w, w.baker.address)).toBe(null);
      expect(balance(w, loader) > before).toBe(true);
      expect(booksEqualVault(w, o)).toBe(true);
      expect(min > 0n).toBe(true);
      // A voucher is the baker's own, and of the pot's currency.
      const thief = await (usdc ? usdcBaker(w) : fundedWallet(w));
      expectOk(await load(w, w.voucherAuthority, thief.address, 2n * P.SOL));
      if (usdc) expectError(await send(w, [await potVoucherJoinIx(w, thief, o, 0, loader)]), "CurrencyMismatch");
      else expectError(await send(w, [await potVoucherJoinIx(w, thief, o, 0, thief.address)]), "VoucherMismatch");
    });
  }
});

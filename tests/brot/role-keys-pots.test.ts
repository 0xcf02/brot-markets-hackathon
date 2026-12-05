/**
 * Purpose: rule 3 at the pot's joins (Sprint 57; `pot_join` 57 and `pot_voucher_join` 58, behind `question-formats`, so the devnet binary
 *          only): each of the six key classes is refused with its own error and nothing moved, in SOL and in USDC; a plain wallet passes
 *          both joins in both currencies (the control). A house pot's own rule (`OperatorCannotJoin`) is raised before rule 3's, and keeps
 *          naming itself (checked here for the house opener and a team key). Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  57 (lane qp)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { joinPot, potVoucherJoinIx } from "./questions-pot-flow";
import { ask, openPot, potWorld, readPot } from "./questions-pot-kit";
import { giveVouchers, keyClasses, loaderFor } from "./role-keys-kit";
import { balance, expectError, expectOk, fundedWallet, send } from "./setup";
import { fundUsdc, USD, usdcOf } from "./usdc-support";

describe("rule 3 at the pot's joins", () => {
  for (const usdc of [false, true]) {
    test(`${usdc ? "USDC" : "SOL"} pot: every key class is refused on pot_join and pot_voucher_join; a plain wallet passes`, async () => {
      const w = await potWorld();
      const classes = await keyClasses(w);
      const amounts = { sol: 5n * P.SOL, usd: 25n * USD };
      for (const { key } of classes) await giveVouchers(w, key.address, amounts);
      const o = await openPot(w, ask(w, { usdc }));
      expectOk(o.sent);
      const amount = usdc ? 25n * USD : 2n * P.SOL;
      const nonce = usdc ? 1n : 0n;
      for (const { name, key, error } of classes) {
        const before = [balance(w, key.address), await usdcOf(w, key.address), balance(w, o.vault)];
        expectError(await joinPot(w, key, o, 0, amount), error);
        const voucher = await potVoucherJoinIx(w, key, o, 0, loaderFor(w, key.address).address, { nonce });
        expectError(await send(w, [voucher]), error);
        const after = [balance(w, key.address), await usdcOf(w, key.address), balance(w, o.vault)];
        expect(after, `${name} moved lamports or units`).toEqual(before);
      }
      expect(readPot(w, o.pot).join_count).toBe(0);
      // The control: a plain wallet joins with its own money, and spends a voucher of its own.
      const plain = await fundedWallet(w, 1_000n);
      await fundUsdc(w, plain.address, 10_000n * USD);
      await giveVouchers(w, plain.address, amounts);
      expectOk(await joinPot(w, plain, o, 0, amount));
      const spent = await potVoucherJoinIx(w, plain, o, 1, loaderFor(w, plain.address).address, { nonce });
      expectOk(await send(w, [spent]));
      expect(readPot(w, o.pot).join_count).toBe(2);
    }, 300_000);
  }

  test("a house pot keeps naming its own refusal: the house opener and a team key get OperatorCannotJoin, before rule 3", async () => {
    const w = await potWorld();
    const classes = await keyClasses(w);
    const o = await openPot(w, ask(w), "house");
    expectOk(o.sent);
    for (const name of ["house opener", "team key", "admin"]) {
      const key = classes.find((c) => c.name === name)!.key;
      expectError(await joinPot(w, key, o, 0, 2n * P.SOL), "OperatorCannotJoin");
    }
    // A key that is no house key of the pot's own (the credits authority) is refused by rule 3.
    const authority = classes.find((c) => c.name === "credits authority")!;
    expectError(await joinPot(w, authority.key, o, 0, 2n * P.SOL), authority.error);
  }, 300_000);
});

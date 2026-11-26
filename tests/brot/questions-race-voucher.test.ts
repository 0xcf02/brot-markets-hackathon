/**
 * Purpose: a voucher joins a race on prices (Sprint 51 fix round, red team M1 and coordinator M6): `pot_voucher_join` reads its
 *          token tail after the race's sponsored accounts, so a voucher spends on a race of two, three and four subjects, in SOL
 *          and in USDC, as a wallet's own join does. Each pot's books equal its vault and the voucher is closed. Needs the SBF
 *          build. Filter: `bun test tests/ -t "race voucher"`.
 * Version: 0.1.0
 * Sprint:  51 (fix round)
 */
import { buildVoucherLoad } from "@brot/sdk/tx";
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { booksEqualVault, joinPot, potVoucherJoinIx } from "./questions-pot-flow";
import { readPot } from "./questions-pot-kit";
import { type Feed, openRaceOf } from "./questions-new-kit";
import { expectOk, send } from "./setup";
import { fundUsdc, USD } from "./usdc-support";
import { load, readVoucher } from "./vouchers";

const SHAPES: [string, Feed[]][] = [
  ["two subjects", ["BTC", "SOL"]],
  ["three subjects", ["BTC", "SOL", "ETH"]],
  ["four subjects", ["WBTC", "BTC", "SOL", "ETH"]],
];

describe("race voucher", () => {
  for (const [label, feeds] of SHAPES) {
    for (const usdc of [false, true]) {
      test(`a voucher joins a race of ${label} in ${usdc ? "USDC" : "SOL"}, and a wallet's own join follows it`, async () => {
        const r = await openRaceOf(feeds, { usdc });
        const { w, at, live } = r;
        expectOk(at.sent);
        const amount = usdc ? 25n * USD : 2n * P.SOL;
        if (usdc) {
          await fundUsdc(w, w.voucherAuthority.address, 1_000n * USD);
          const loader = w.voucherAuthority;
          expectOk(
            await send(w, [
              await buildVoucherLoad({ loader, baker: w.baker.address, lamports: amount, nonce: 0n, usdc: w.usdc }),
            ]),
          );
        } else expectOk(await load(w, w.voucherAuthority, w.baker.address, amount));
        expectOk(await send(w, [await potVoucherJoinIx(w, w.baker, at, 1, w.voucherAuthority.address, { live })]));
        expect(await readVoucher(w, w.baker.address)).toBe(null);
        const pot = readPot(w, at.pot);
        expect([pot.join_count, pot.books.voucher[1]]).toEqual([1, amount]);
        expect(booksEqualVault(w, at)).toBe(true);
        // The same wallet's own money joins the same race after its voucher did.
        if (!usdc) expectOk(await joinPot(w, w.baker, at, 0, P.SOL, { live }));
        expect(booksEqualVault(w, at)).toBe(true);
      });
    }
  }
});

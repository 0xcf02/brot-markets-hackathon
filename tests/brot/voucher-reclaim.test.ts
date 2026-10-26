/**
 * Purpose: `voucher_reclaim` on the binary (V5-PROGRAM-SPEC section 5.8; Sprint 27): from a voucher's `expires_at` on,
 *          any wallet sends its every lamport, the principal, the rent and any sent to it by hand, to the loader it
 *          stores, and closes it (`VoucherReclaimed`; I14′, I20); before then it is refused (`VoucherNotExpired`), and
 *          another loader slot is refused (`VoucherMismatch`), with nothing moved. Neither the pause nor the VOUCHER
 *          switch stops it (section 6.1). Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";
import { lamports } from "@solana/kit";

import { DEFAULT_SWITCHES } from "./flows";
import * as I from "./instructions";
import { layoutSize } from "./layouts";
import * as P from "./program";
import { balance, expectError, expectOk, fundedWallet, now, rentFor, send, setTime } from "./setup";
import { VOUCHER } from "./structs-v5";
import { load, readVoucher, reclaimIx, switchesIx, validityIx, voucherWorld } from "./vouchers";

const SOL = P.SOL;
const DAY = 86_400n;

describe("voucher_reclaim", () => {
  test("before expiry refused; from expiry on, every lamport back to the loader, by anyone, paused or switched off", async () => {
    const w = await voucherWorld();
    expectOk(await send(w, [await validityIx(w.admin, Number(DAY))]));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, SOL, 3n));
    const voucher = await P.voucherPda(w.baker.address, 3n);
    // One lamport sent by hand also goes back to whoever loaded it.
    w.client.svm.airdrop(voucher, lamports(1n));
    const rent = rentFor(w, layoutSize(VOUCHER));
    const held = balance(w, voucher);
    expect(held).toBe(SOL + rent + 1n);

    const stranger = await fundedWallet(w);
    expectError(await send(w, [await reclaimIx(w.baker.address, w.voucherAuthority.address, 3n)]), "VoucherNotExpired");
    setTime(w.client, now(w.client) + DAY - 1n);
    expectError(await send(w, [await reclaimIx(w.baker.address, w.voucherAuthority.address, 3n)]), "VoucherNotExpired");
    setTime(w.client, now(w.client) + 1n);
    expectError(await send(w, [await reclaimIx(w.baker.address, stranger.address, 3n)]), "VoucherMismatch");
    expect(balance(w, voucher)).toBe(held);

    // Neither the pause nor the switch reads it (section 6.1).
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled & ~P.FEATURE.Voucher)]));
    const before = balance(w, w.voucherAuthority.address);
    const sent = expectOk(await send(w, [await reclaimIx(w.baker.address, w.voucherAuthority.address, 3n)]));
    expect(balance(w, w.voucherAuthority.address) - before).toBe(held);
    expect([balance(w, voucher), await readVoucher(w, w.baker.address, 3n)]).toEqual([0n, null]);
    expect(sent.events).toEqual([
      {
        name: "VoucherReclaimed",
        data: {
          ...{ voucher, baker: w.baker.address, loaded_by: w.voucherAuthority.address, lamports: SOL, nonce: 3n },
          rent_returned: rent + 1n,
        },
      },
    ]);
    // Reclaimed once: the voucher is gone.
    const again = await send(w, [await reclaimIx(w.baker.address, w.voucherAuthority.address, 3n)]);
    expectError(again, "WrongOwner");
  });
});

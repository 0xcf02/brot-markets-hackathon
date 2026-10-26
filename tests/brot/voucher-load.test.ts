/**
 * Purpose: `voucher_load` on the binary (V5-PROGRAM-SPEC sections 5.8 and 10; Sprint 27): the voucher authority or the
 *          admin loads a voucher for one baker with its own SOL, paying its rent, `voucher_validity_secs` (60 days)
 *          from when it lands; every other key is refused (`NotVoucherAuthority`): a team key, the house opener, the
 *          credits authority, the baker; nor for itself (`VoucherForItsLoader`); a voucher of nothing
 *          (`VoucherBelowMinEntry`), the VOUCHER switch off
 *          (`FeatureDisabled`) and a second load at the same nonce (`AlreadyInitialized`, A-9) are refused with nothing
 *          moved; the pause does not stop it (I10′ names the joins). Runs after the SBF build.
 */
import { describe, expect, test } from "bun:test";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./flows";
import * as I from "./instructions";
import { layoutSize } from "./layouts";
import * as P from "./program";
import { balance, expectError, expectOk, now, rentFor, send } from "./setup";
import { VOUCHER } from "./structs-v5";
import { load, readVoucher, switchesIx, voucherWorld } from "./vouchers";

const SOL = P.SOL;

describe("voucher_load", () => {
  test("the voucher authority and the admin load, each with its own SOL and rent, valid 60 days", async () => {
    const w = await voucherWorld();
    const rent = rentFor(w, layoutSize(VOUCHER));
    for (const [loader, nonce] of [
      [w.voucherAuthority, 1n],
      [w.admin, 2n],
    ] as const) {
      const before = balance(w, loader.address);
      const sent = expectOk(await load(w, loader, w.baker.address, SOL / 2n, nonce));
      expect(before - balance(w, loader.address)).toBe(SOL / 2n + rent);
      const at = await P.voucherPda(w.baker.address, nonce);
      expect(balance(w, at)).toBe(SOL / 2n + rent);
      const expiresAt = now(w.client) + BigInt(DEFAULT_LIMITS.voucher_validity_secs);
      expect(await readVoucher(w, w.baker.address, nonce)).toMatchObject({
        ...{ tag: P.ACCOUNT_TAG_V5.Voucher, version: 1, baker: w.baker.address, lamports: SOL / 2n },
        ...{ expires_at: expiresAt, loaded_by: loader.address, nonce },
      });
      expect(sent.events).toEqual([
        {
          name: "VoucherLoaded",
          data: {
            loaded_by: loader.address,
            baker: w.baker.address,
            voucher: at,
            lamports: SOL / 2n,
            nonce,
            expires_at: expiresAt,
          },
        },
      ]);
    }
  });

  test("neither the voucher authority nor the admin loads a voucher for itself: only its baker spends one", async () => {
    const w = await voucherWorld();
    for (const loader of [w.voucherAuthority, w.admin]) {
      const before = balance(w, loader.address);
      expectError(await load(w, loader, loader.address, SOL), "VoucherForItsLoader");
      expect([balance(w, loader.address), await readVoucher(w, loader.address)]).toEqual([before, null]);
    }
  });

  test("no other key loads one: a team key, the house opener, the credits authority, the baker", async () => {
    const w = await voucherWorld();
    for (const signer of [w.team, w.opener, w.authority, w.baker]) {
      const before = balance(w, signer.address);
      expectError(await load(w, signer, w.baker.address, SOL), "NotVoucherAuthority");
      expect(balance(w, signer.address)).toBe(before);
    }
    expect(await readVoucher(w, w.baker.address)).toBeNull();
  });

  test("a voucher of nothing, the VOUCHER switch off and a second load at the same nonce are refused", async () => {
    const w = await voucherWorld();
    expectError(await load(w, w.voucherAuthority, w.baker.address, 0n), "VoucherBelowMinEntry");
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled & ~P.FEATURE.Voucher)]));
    expectError(await load(w, w.voucherAuthority, w.baker.address, SOL), "FeatureDisabled");
    expectOk(await send(w, [await switchesIx(w.admin, DEFAULT_SWITCHES.features_enabled)]));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, SOL));
    const before = balance(w, w.voucherAuthority.address);
    expectError(await load(w, w.voucherAuthority, w.baker.address, 2n * SOL), "AlreadyInitialized");
    expect(balance(w, w.voucherAuthority.address)).toBe(before);
    expect((await readVoucher(w, w.baker.address))?.lamports).toBe(SOL);
  });

  test("the pause does not stop a load: it moves no money into a campaign (I10′)", async () => {
    const w = await voucherWorld();
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, SOL));
  });
});

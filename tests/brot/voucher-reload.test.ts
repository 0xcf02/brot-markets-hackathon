/**
 * Purpose: whether `voucher_load` re-creates a voucher at a nonce already used once its account has closed (Sprint 33's
 *          fix round 2, item 4; V5-PROGRAM-SPEC section 5.8), on the binary: a voucher is loaded, reclaimed after its
 *          expiry (the account closes), then loaded again at the same nonce. The program accepts the second load: a
 *          voucher's nonce guards against a second load only while the voucher lives (the SDK's builder says so, "once
 *          it is spent or reclaimed the same nonce loads a new one"). This test pins that behaviour as a guard for the
 *          panel, which therefore skips any line whose voucher the ledger or the indexer has seen in any status
 *          (app/features/admin/crumbs/pending.ts); a program-side refusal is an open item for a program sprint. Runs
 *          after the SBF build.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round 2)
 */
import { describe, expect, test } from "bun:test";

import * as P from "./program";
import { expectOk, now, send, setTime } from "./setup";
import { load, readVoucher, reclaimIx, validityIx, voucherWorld } from "./vouchers";

const DAY = 86_400n;

describe("voucher_load at a used nonce", () => {
  test("a closed voucher's nonce loads a new voucher: the nonce guards only a live one", async () => {
    const w = await voucherWorld();
    expectOk(await send(w, [await validityIx(w.admin, Number(DAY))]));
    expectOk(await load(w, w.voucherAuthority, w.baker.address, P.SOL, 7n));
    setTime(w.client, now(w.client) + DAY);
    expectOk(await send(w, [await reclaimIx(w.baker.address, w.voucherAuthority.address, 7n)]));
    expect(await readVoucher(w, w.baker.address, 7n)).toBeNull();
    // The same nonce again, the first voucher closed: the program accepts it.
    expectOk(await load(w, w.voucherAuthority, w.baker.address, P.SOL, 7n));
    expect(await readVoucher(w, w.baker.address, 7n)).not.toBeNull();
  }, 30_000);
});

/**
 * Purpose: a USDC prize's sign sheet and words (2026-11-11, the reviews of the USDC prize): the sheet's headline names the
 *          USDC at most, from the debit (`usdcAtMost`), never only the SOL of the rent and the fee; a SOL prize has none;
 *          a USDC account that cannot pay a prize is told in a prize's words, with what it takes and what it holds.
 *          Filter: `bun test tests/ -t "a USDC prize's sheet"`.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import { describe, expect, test } from "bun:test";

import { ACT } from "../../app/features/act/copy";
import { sponsorAct } from "../../app/features/act/site-act";
import { USDC_PRIZE } from "../../app/features/usdc/copy-usdc";

const prepared = (usdc?: { units: bigint; maxUnits: bigint }) =>
  ({
    ok: true,
    stage: "ready",
    summary: {
      trusted: true,
      lines: ["Add a prize to USDC campaign …"],
      lamportsAtMost: 0n,
      unitsAtMost: 500_000_000n,
      networkFeeAtMost: 5_000n,
    },
    simulation: { ok: true, errorName: null },
    transaction: { messageBytes: new Uint8Array([1]) },
    message: { lifetimeConstraint: { lastValidBlockHeight: 10n } },
    debit: {
      payment: 0n,
      maxPayment: 0n,
      rent: 2_000_000n,
      networkFee: 5_000n,
      total: 2_005_000n,
      maxTotal: 2_005_000n,
      ...(usdc ? { usdc: { mint: "m", ...usdc } } : {}),
    },
  }) as never;

describe("a USDC prize's sheet", () => {
  test("the headline names the USDC at most; a SOL prize's names none", () => {
    const act = sponsorAct(prepared({ units: 500_000_000n, maxUnits: 500_000_000n }), undefined);
    expect([act.usdcAtMost, act.lamportsAtMost, act.rents]).toEqual([500_000_000n, 2_005_000n, 2_000_000n]);
    expect(ACT.atMostUsdc("500")).toBe("At most 500 USDC leaves your USDC account for it, plus the SOL below.");
    expect(sponsorAct(prepared(), undefined).usdcAtMost).toBeUndefined();
  });

  test("a USDC account that cannot pay a prize is told so in a prize's words", () => {
    expect(USDC_PRIZE.funds("NotEnoughUnits", "500", "20")).toBe(
      "This prize takes 500 USDC. Your USDC account holds 20 USDC.",
    );
    expect(USDC_PRIZE.funds("TokenAccountFrozen", "500", "20")).toContain("No prize can be paid from it");
    for (const p of ["NoTokenAccount", "TokenAccountFrozen", "WrongMint", "NotEnoughUnits", "other"])
      expect(USDC_PRIZE.funds(p, "1", "0")).not.toMatch(/entry|Turbo/);
  });
});

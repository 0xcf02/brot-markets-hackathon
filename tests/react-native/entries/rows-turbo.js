/**
 * Purpose: the two kinds of tests/vectors/turbo-vectors.csv (programs/brot-markets/tests/math_vectors_turbo.rs): a
 *          join's `turbo_surcharge`, and `turbo_entry`, the Turbo snapshot with what one entry's Turbo returns under
 *          each settle mode, passed to `@brot/sdk/read` and printed as the Rust wrote them. The same calls as the Bun
 *          replay (tests/sdk/turbo-vectors.test.ts).
 * Version: 0.0.1
 * Sprint:  28 (the Turbo pool)
 */
import { entryTurbo, SettleMode, Side, turboSnapshot, turboSurcharge } from "@brot/sdk/read";

import { attempt, shown } from "./outcome";

function turboEntry([mode, side, tW, tL, feeBps, yes, no, lateYes, lateNo]) {
  const settle = SettleMode[mode];
  const winning = side === "Yes" ? Side.Yes : Side.No;
  const snap = attempt(() => turboSnapshot(settle, BigInt(tW), BigInt(tL), Number(feeBps)));
  if (!snap.ok) return snap.text;
  const entry = { yes: BigInt(yes), no: BigInt(no), lateYes: BigInt(lateYes), lateNo: BigInt(lateNo) };
  const paid = shown(attempt(() => entryTurbo(settle, winning, snap.value, entry)));
  return `${snap.value.fee};${snap.value.distributable};${paid}`;
}

export const TURBO_ROWS = {
  turbo_surcharge: ([amount, bps]) => shown(attempt(() => turboSurcharge(BigInt(amount), Number(bps)))),
  turbo_entry: turboEntry,
};

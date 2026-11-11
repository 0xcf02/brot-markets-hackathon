/**
 * Purpose: the three kinds of tests/vectors/usdc-vectors.csv (programs/brot-markets/tests/math_vectors_usdc.rs): whole
 *          US$ in USDC units, a USDC join's US$ value, and the co-creator's split of a creator share, passed to
 *          `@brot/sdk/read` and printed as the Rust wrote them. The same calls as the Bun replay
 *          (tests/sdk/usdc-vectors.test.ts).
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators)
 */
import { splitShare, usdcUsdMicros, usdUnits } from "@brot/sdk/read";

import { attempt, shown } from "./outcome";

export const USDC_ROWS = {
  usd_units: ([usd]) => shown(attempt(() => usdUnits(BigInt(usd)))),
  usdc_usd_micros: ([amount]) => String(usdcUsdMicros(BigInt(amount))),
  co_split: ([share, bps]) =>
    shown(
      attempt(() => splitShare(BigInt(share), Number(bps))),
      (s) => `${s.creator};${s.coCreator}`,
    ),
};

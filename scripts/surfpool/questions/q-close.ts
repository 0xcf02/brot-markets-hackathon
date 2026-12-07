/**
 * Purpose: the closing-price kind (kind 8, QUESTION-EXPANSION-INVENTORY rows 6 and 7), SOL and USDC, on captured MAINNET Pyth bytes
 *          (SOL/USD and BTC/USD): a campaign opens on the feed's sponsored account (a target at the price now opens: "up or down"), bakers
 *          join both sides before the deadline, and after it the FIRST update of the feed at or after the deadline (its previous aggregate
 *          before it, published within 60 s of it) decides: `6` SOL closes at or above a target above the price now, `7` BTC closes
 *          above its opening price (the target is the price at opening). The mainnet build refuses the kind (`PRICE_AT_CLOSE_OPENS`).
 * Version: 0.1.1 (Sprint 58, lane qw: tracked price feeds are per world; 0.1.0)
 * Sprint:  56 (lane qp, fix round); 58
 */
import { ReaderKind } from "@brot/sdk/read";

import { feedOf, fresh, LIVE, postProof, sponsoredOf, track } from "./prices";
import { yes } from "./q-kinds";
import type { Scenario } from "./scenarios";
import { advance, nowOf } from "./world";

const onGrid = (at: bigint, grid = 300n) => at - (((at % grid) + grid) % grid);

/** A close question on `symbol`: the target `pct` percent over the price now (0 for "above its opening price"), the close one over the target. */
const close =
  (q: string, symbol: string, pct: bigint, hours: bigint): Scenario =>
  (w, usdc) =>
    yes(w, usdc, `question ${q}`, { kind: ReaderKind.PriceAtClose }, async () => {
      track(w, symbol);
      await fresh(w);
      const target = (LIVE[symbol]! * (100n + pct)) / 100n;
      const metric = await sponsoredOf(symbol);
      const feedId = Uint8Array.from(Buffer.from(feedOf(symbol).hex, "hex"));
      const deadlineAt = onGrid((await nowOf(w)) + hours * 3_600n);
      return {
        ask: { kind: ReaderKind.PriceAtClose, metric, target, deadlineAt, feedId },
        reach: async () => {
          await advance(w, deadlineAt + 30n - (await nowOf(w)));
          return postProof(w, symbol, target + target / 100n, deadlineAt + 1n, deadlineAt - 1n);
        },
      };
    });

export const closeRuns: Record<string, Scenario> = { "6": close("6", "SOL", 2n, 48n), "7": close("7", "BTC", 0n, 1n) };

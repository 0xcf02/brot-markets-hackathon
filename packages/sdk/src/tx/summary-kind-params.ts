/**
 * Purpose: what the summary says for the eight kind parameters an admin signs (`admin_set_kind_params`, Sprint 23;
 *          V5-PROGRAM-SPEC section 5.12): each slot set, by the name of the reader that reads it, with the bound the
 *          setter holds it to. Sprint 43's pool-price kind claims slots 0 to 4 (constants/pool.rs); a value outside
 *          its bound is said to be refused (`LimitOutOfRange`, `KindParams::validate`); slots 5 to 7 are read by none.
 * Version: 0.0.1 (moved out of ./summary-config.ts, which said no reader read them)
 * Sprint:  43 (the pool-price kind)
 */
import { POOL_KIND_BOUNDS, POOL_KIND_SLOTS } from "../read/constants";

type Bound = { min: bigint; max: bigint | null };
/** Each claimed slot's words and bound (none for the pool's minimum age); `undefined` for a slot no reader reads. */
const CLAIMED: Record<number, { name: string; unit: string; bound?: Bound }> = {
  [POOL_KIND_SLOTS.minLiquidityUsd]: {
    name: "the pool-price kind's minimum liquidity",
    unit: "US$",
    bound: POOL_KIND_BOUNDS.minLiquidityUsd,
  },
  [POOL_KIND_SLOTS.minDistanceBps]: {
    name: "the pool-price kind's minimum target distance",
    unit: "bps",
    bound: POOL_KIND_BOUNDS.minDistanceBps,
  },
  [POOL_KIND_SLOTS.minWindowSecs]: {
    name: "the pool-price kind's shortest window",
    unit: "s",
    bound: POOL_KIND_BOUNDS.minWindowSecs,
  },
  [POOL_KIND_SLOTS.minAgeSecs]: { name: "the pool-price kind's minimum pool age", unit: "s" },
  [POOL_KIND_SLOTS.gapCapSecs]: {
    name: "the pool-price kind's gap cap",
    unit: "s",
    bound: POOL_KIND_BOUNDS.gapCapSecs,
  },
};

const outside = (value: bigint, b: Bound | undefined) =>
  b !== undefined && (value < b.min || (b.max !== null && value > b.max));

/** One set slot in words: its reader's name and value, or its number when no reader reads it. */
function slotText(index: number, value: bigint): string {
  const claimed = CLAIMED[index];
  if (!claimed) return `slot ${index}: ${value} (read by no reader)`;
  const refused = outside(value, claimed.bound) ? " (outside its bound: the program refuses it, LimitOutOfRange)" : "";
  return `slot ${index}, ${claimed.name}: ${value} ${claimed.unit}${refused}`;
}

/** The eight kind parameters, 0 off: the pool-price kind opens only with its slots 0 to 4 all set. */
export function kindParamsText(k: { slots: readonly bigint[] }): string {
  const set = k.slots.map((v, i) => [i, v] as const).filter(([, v]) => v !== 0n);
  const text = set.length === 0 ? "all off" : set.map(([i, v]) => slotText(i, v)).join(", ");
  return `${text}; read by every pool-price opening after it, which opens only with slots 0 to 4 all set`;
}

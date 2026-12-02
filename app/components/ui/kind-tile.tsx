/**
 * Purpose: the campaign's kind as a letter tile on the kind's own colour, with its name beside it in the screens. The six kinds (P1 §4.2, and the Meteora graduation) map from the program's reader kinds in the SDK's TP table.
 * Version: 0.1.1 (Sprint 46: the Clock and a stake share, K and S, in the pool's and the stake's colours)
 * Sprint:  09 (site shell, theme and wallet; the design of Sprint -1); 46
 */
import { cx } from "./cx";

export type KindName =
  | "price"
  | "burn"
  | "lock"
  | "pool"
  | "stake"
  | "curve"
  | "checkins"
  | "average"
  | "close"
  | "clock"
  | "stake-share"
  | "cake"
  | "damm-fees"
  | "amm-locked-lp"
  | "clmm-fees"
  | "curve-within"
  | "pepper-curve"
  | "kamino-vault-fees"
  | "hub-burns";

const TONE: Record<KindName, string> = {
  price: "bg-k-price-bg text-k-price-fg",
  burn: "bg-k-burn-bg text-k-burn-fg",
  lock: "bg-k-lock-bg text-k-lock-fg",
  pool: "bg-k-pool-bg text-k-pool-fg",
  stake: "bg-k-stake-bg text-k-stake-fg",
  curve: "bg-k-curve-bg text-k-curve-fg",
  checkins: "bg-k-pool-bg text-k-pool-fg",
  average: "bg-k-price-bg text-k-price-fg",
  close: "bg-k-price-bg text-k-price-fg",
  clock: "bg-k-pool-bg text-k-pool-fg",
  "stake-share": "bg-k-stake-bg text-k-stake-fg",
  // Sprint 47: kind 19, two answers read from a Cake.
  cake: "bg-k-price-bg text-k-price-fg",
  // Sprint 55: kinds 11 to 15, 17 and 18, in the colours of what each moves: a pool's, a lock's, a curve's.
  "damm-fees": "bg-k-pool-bg text-k-pool-fg",
  "amm-locked-lp": "bg-k-lock-bg text-k-lock-fg",
  "clmm-fees": "bg-k-pool-bg text-k-pool-fg",
  "curve-within": "bg-k-curve-bg text-k-curve-fg",
  "pepper-curve": "bg-k-curve-bg text-k-curve-fg",
  "kamino-vault-fees": "bg-k-pool-bg text-k-pool-fg",
  "hub-burns": "bg-k-burn-bg text-k-burn-fg",
};

// The approved prototype's letters (prototype-lab/campaigns, ui/parts.js): $ for a price, P for a pool, V for a validator.
const LETTER: Record<KindName, string> = {
  price: "$",
  burn: "B",
  lock: "L",
  pool: "P",
  stake: "V",
  curve: "G",
  checkins: "C",
  average: "A",
  close: "T",
  clock: "K",
  "stake-share": "S",
  cake: "2",
  "damm-fees": "F",
  "amm-locked-lp": "O",
  "clmm-fees": "Q",
  "curve-within": "W",
  "pepper-curve": "R",
  "kamino-vault-fees": "Y",
  "hub-burns": "H",
};

export function KindTile({ kind, small, className }: { kind: KindName; small?: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "grid shrink-0 place-items-center rounded-sm font-display font-bold",
        small ? "size-[30px] text-base" : "size-10 text-[21px]",
        TONE[kind],
        className,
      )}
    >
      {LETTER[kind]}
    </span>
  );
}

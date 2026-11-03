/**
 * Purpose: the board's colours, by name, drawn from the brand's tokens only (app/styles/tokens.css, BRAND.md §5), so
 *          that a label or a board's band follows the theme switch: a solid `bar` for the thin label bars and the
 *          board's band, and a `chip` pair (background and text, 4.5:1 in both themes) for a label opened into its
 *          name. The order is the one the label picker shows.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import type { Color } from "./types";

type Swatch = { bar: string; bg: string; fg: string; name: string };

export const PALETTE: Record<Color, Swatch> = {
  crust: { bar: "var(--accent)", bg: "var(--st-open-bg)", fg: "var(--st-open-fg)", name: "Crust" },
  yes: { bar: "var(--yes-bar)", bg: "var(--yes-bg)", fg: "var(--yes-fg)", name: "Green" },
  no: { bar: "var(--no-bar)", bg: "var(--no-bg)", fg: "var(--no-fg)", name: "Red" },
  warn: { bar: "var(--warn)", bg: "var(--st-review-bg)", fg: "var(--st-review-fg)", name: "Honey" },
  price: { bar: "var(--k-price-fg)", bg: "var(--k-price-bg)", fg: "var(--k-price-fg)", name: "Slate" },
  burn: { bar: "var(--k-burn-fg)", bg: "var(--k-burn-bg)", fg: "var(--k-burn-fg)", name: "Ember" },
  lock: { bar: "var(--k-lock-fg)", bg: "var(--k-lock-bg)", fg: "var(--k-lock-fg)", name: "Lilac" },
  pool: { bar: "var(--k-pool-fg)", bg: "var(--k-pool-bg)", fg: "var(--k-pool-fg)", name: "Wheat" },
  stake: { bar: "var(--k-stake-fg)", bg: "var(--k-stake-bg)", fg: "var(--k-stake-fg)", name: "Plum" },
  curve: { bar: "var(--k-curve-fg)", bg: "var(--k-curve-bg)", fg: "var(--k-curve-fg)", name: "Oat" },
};

export const COLORS = Object.keys(PALETTE) as Color[];

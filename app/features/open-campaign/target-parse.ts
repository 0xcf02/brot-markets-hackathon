/**
 * Purpose: a typed target as the program stores it (moved from draft.ts, Sprint 43): digits parsed as text into a
 *          bigint, never through a float; a price in the feed's own exponent, a raw supply or liquidity as a whole
 *          number, a stake target in lamports. A comma only groups thousands, and a target has no more precision than
 *          the sentence prints. A price per token in a pool is pool-target.ts's.
 * Version: 0.1.1 (a price's rounding side for "up or down", 2026-11-11; 0.1.0, the Sprint 19 reviews' rules)
 * Sprint:  19 (site: open a campaign); 43
 */
import type { TargetUnit } from "./kinds";

/**
 * Digits with an optional dot and at most `decimals` decimals. A comma is read only as a thousands separator in its
 * place ("120,000"); anywhere else ("1,5") the text is refused rather than guessed, since the entry panel reads a comma
 * as a decimal point (the Sprint 19 adversarial review, M5).
 */
export function parseScaled(text: string, decimals: number): bigint | null {
  const plain = text.trim();
  const match = /^(\d{1,40}|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(plain);
  if (!match || decimals < 0) return null;
  const whole = match[1].replace(/,/g, "");
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) return null;
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
}

/**
 * No more precision than the sentence prints (M4), so every page states the very threshold the program stores: a price
 * at most 2 decimals from US$1 up and 6 significant digits below it; SOL at most 4 decimals; raw units whole.
 */
export function withinPrecision(unit: TargetUnit, text: string): boolean {
  const [whole, fraction = ""] = text.trim().replace(/,/g, "").split(".");
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(fraction)) return false; // "abc", "1e5": parseScaled says why
  if (unit === "raw") return fraction === "";
  if (unit === "sol") return fraction.length <= 4;
  if (BigInt(whole || "0") > 0n) return fraction.length <= 2;
  return fraction.replace(/^0+/, "").length <= 6;
}

/**
 * The target in the kind's raw unit: the feed's exponent for a price (needs it read), lamports for SOL. A price per
 * token in a pool needs the pool's unit (`poolTargetOf`): `null` here.
 */
export function parseTarget(unit: TargetUnit, text: string, priceExponent: number | null): bigint | null {
  if (unit === "quote" || !withinPrecision(unit, text)) return null;
  if (unit === "usd") return priceExponent === null || priceExponent > 0 ? null : parseScaled(text, -priceExponent);
  return parseScaled(text, unit === "sol" ? 9 : 0);
}

/**
 * A price as the box takes it: 2 decimals from 1 up, 6 significant digits below, no grouping. `round` picks the side
 * when digits are dropped: "down" or "up" for a target that must not pass the price ("up or down": the price now stays
 * on YES's side), the nearest otherwise. Exact on the raw integer, never through a float.
 */
export function priceInput(raw: bigint, exponent: number, round: "nearest" | "down" | "up" = "nearest"): string {
  const value = Number(raw) * 10 ** exponent;
  const decimals = value >= 1 ? 2 : 5 - Math.floor(Math.log10(value));
  const drop = -exponent - decimals;
  if (raw <= 0n || !Number.isFinite(decimals) || drop <= 0) {
    const options = value < 1 ? { maximumSignificantDigits: 6 } : { maximumFractionDigits: 2 };
    return new Intl.NumberFormat("en-US", { ...options, useGrouping: false }).format(value);
  }
  const step = 10n ** BigInt(drop);
  const rest = raw % step;
  const up = rest !== 0n && (round === "up" || (round === "nearest" && rest * 2n >= step));
  const digits = (raw / step + (up ? 1n : 0n)).toString().padStart(decimals + 1, "0");
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return fraction ? `${digits.slice(0, -decimals)}.${fraction}` : digits.slice(0, -decimals);
}

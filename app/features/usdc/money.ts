/**
 * Purpose: an amount in the campaign's own currency (Sprint 37b): SOL in lamports (nine decimals) or USDC in units
 *          (six decimals, one unit a micro-dollar), parsed from text and written back exactly, never through a float,
 *          and the currency always named beside the number. A USDC campaign's rents and network fee stay in SOL.
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
import { Currency, USDC_PER_USD } from "@brot/sdk/read";

import { parseSol, sol4, solText } from "../entry/amount";
import { solShort } from "../campaigns/when";

export type Money = "SOL" | "USDC";

export const moneyOf = (currency: Currency | number): Money => (currency === Currency.Usdc ? "USDC" : "SOL");

const USDC_TEXT = /^(\d{0,12})(?:[.,](\d{0,6}))?$/;

/** "12.5" → 12,500,000 units; at most six decimals, a dot or a comma, never a sign or an exponent; `null` for 0. */
export function parseUsdc(text: string): bigint | null {
  const match = USDC_TEXT.exec(text.trim());
  if (!match) return null;
  const [, whole, fraction = ""] = match;
  if (whole === "" && fraction === "") return null;
  const units = BigInt(whole || "0") * USDC_PER_USD + BigInt(fraction.padEnd(6, "0") || "0");
  return units > 0n ? units : null;
}

/** 12,500,000 units → "12.5": the shortest text `parseUsdc` reads back as the same units. */
export function usdcText(units: bigint): string {
  const whole = units / USDC_PER_USD;
  const fraction = (units % USDC_PER_USD).toString().padStart(6, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** USDC to the cent: rounded down by default (what may come back), up for what leaves the wallet. */
export function usdc2(units: bigint, round: "down" | "up" = "down"): string {
  const step = 10_000n; // 0.01 USDC
  const cents = round === "up" ? (units + step - 1n) / step : units / step;
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
}

/** Text in `money` read as its smallest unit. */
export const parseAmount = (text: string, money: Money): bigint | null =>
  money === "USDC" ? parseUsdc(text) : parseSol(text);

/** The smallest units written back as text `parseAmount` reads. */
export const amountText = (value: bigint, money: Money): string => (money === "USDC" ? usdcText(value) : solText(value));

/** A figure with its currency named: "0.5000 SOL", "12.50 USDC". */
export const shown = (value: bigint, money: Money, round: "down" | "up" = "down"): string =>
  money === "USDC" ? `${usdc2(value, round)} USDC` : `${sol4(value, round)} SOL`;

/** The number alone, as the panels print it: SOL to four decimals, USDC to the cent (rounded as `round`). */
export const figure = (value: bigint, money: Money, round: "down" | "up" = "down"): string =>
  money === "USDC" ? usdc2(value, round) : sol4(value, round);

/** The number alone, every smallest unit kept and trailing zeros dropped: "0.495" SOL, "12.5" USDC. */
export const exactOf = (value: bigint, money: Money): string => (money === "USDC" ? usdcText(value) : solText(value));

/** A currency as the read API may name it (lane s37a): "USDC", "Usdc" or 1 is USDC; anything else, or none, SOL. */
export const moneyOfApi = (currency: string | number | undefined): Money =>
  currency === 1 || (typeof currency === "string" && currency.toUpperCase() === "USDC") ? "USDC" : "SOL";

/** A pot or a side, short, with its currency: "1.2345 SOL", "1,000.5 USDC" as "1000.5 USDC" (no grouping). */
export const short = (value: bigint, money: Money): string =>
  money === "USDC" ? `${usdc2(value).replace(/\.?0+$/, "")} USDC` : solShort(value);

/** One whole unit of `money` in its smallest units, the "per 1" of a return. */
export const ONE: Record<Money, bigint> = { SOL: 1_000_000_000n, USDC: USDC_PER_USD };

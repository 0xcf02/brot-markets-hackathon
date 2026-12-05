/**
 * Purpose: the Victory Screen's figures as text: an amount in the campaign's own currency (SOL trimmed to the digits that
 *          matter, at least two; USDC to the cent), the number inside it for the count-up, a SOL win's US$ value at the
 *          price read now (display only), and the receipt's days in UTC. Pure, so tests read it; ./present.ts re-exports
 *          them, where they were before the file passed 200 lines.
 * Version: 0.1.0 (moved out of ./present.ts, unchanged)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100); 49's fix round
 */
import { figure, type Money } from "@/features/usdc/money";

/** The number in an amount as shown, and its decimals, for the count-up: "+3.17 SOL" → 3.17, 2. */
export function countOf(shown: string): { value: number; decimals: number } {
  const digits = /[\d,]+(?:\.(\d+))?/.exec(shown);
  if (!digits) return { value: 0, decimals: 0 };
  return { value: Number(digits[0].replace(/,/g, "")), decimals: digits[1]?.length ?? 0 };
}

/** "3.17 SOL", "0.0042 SOL", "12.50 USDC". */
export function amountOf(value: bigint, money: Money): string {
  const n = figure(value, money);
  return `${money === "SOL" ? n.replace(/(\.\d\d\d*?)0+$/, "$1") : n} ${money}`;
}

/** A SOL amount in US$ at `price` (an integer and its power of ten), to the cent: "≈ US$594.06". */
export function usdOf(lamports: bigint, price: { price: bigint; exponent: number } | null): string | null {
  if (!price || price.price <= 0n || lamports <= 0n) return null;
  const up = 10n ** BigInt(Math.max(0, price.exponent));
  const down = 10n ** 9n * 10n ** BigInt(Math.max(0, -price.exponent));
  const cents = (lamports * price.price * up * 100n) / down;
  return `≈ US$${(cents / 100n).toLocaleString("en-US")}.${(cents % 100n).toString().padStart(2, "0")}`;
}

/** "Nov 12" for a time in seconds, in UTC: the receipt's short day. */
export const shortDayOf = (seconds: bigint): string =>
  new Date(Number(seconds) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "Nov 12, 2026" for a time in seconds, in UTC. */
export const dayOf = (seconds: bigint): string =>
  new Date(Number(seconds) * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

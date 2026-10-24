/**
 * Purpose: how the dashboard writes what the indexer counted: SOL from lamport strings, short and exact (the card's
 *          figure rounds, its title keeps every lamport; a range carries the unit once), counts compacted past ten
 *          thousand, a part as a share of a whole (whole percents, or one decimal for a rate), a time as "4h ago"
 *          against the indexer's clock, and the bar width of a value against the largest. Pure; bigint until the last
 *          step, so nothing is lost before it is shown.
 * Version: 0.1.2
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { formatSol } from "@/lib/brot";

const LAMPORTS = 1_000_000_000n;
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** "12.95 SOL", "0.0123 SOL", "1.2K SOL": two decimals from 1 SOL, four below it, compact from 10,000. */
export function sol(lamports: string): string {
  const value = BigInt(lamports);
  if (value === 0n) return "0 SOL";
  if (value >= 10_000n * LAMPORTS) return `${compact.format(Number(value / LAMPORTS))} SOL`;
  const digits = value >= LAMPORTS ? 2 : 4;
  const scale = 10n ** BigInt(9 - digits);
  const rounded = (value + scale / 2n) / scale;
  const whole = rounded / 10n ** BigInt(digits);
  const part = (rounded % 10n ** BigInt(digits)).toString().padStart(digits, "0").replace(/0+$/, "");
  if (whole === 0n && part === "") return "< 0.0001 SOL";
  return `${whole.toLocaleString("en-US")}${part ? `.${part}` : ""} SOL`;
}

/** "0.55–1 SOL" between two amounts, the unit once; one amount when they are the same. */
export const solRange = (low: string, high: string): string =>
  low === high ? sol(low) : `${sol(low).replace(/ SOL$/, "")}–${sol(high)}`;

/** Every lamport, for a title attribute: "12.950000000 SOL". */
export const solExact = (lamports: string): string => `${formatSol(BigInt(lamports))} SOL`;

/** "1,284", then "12.9K" from ten thousand. */
export function count(text: string): string {
  const n = Number(text);
  return n >= 10_000 ? compact.format(n) : n.toLocaleString("en-US");
}

/** `part` over `whole` as "42%" (whole numbers; "< 1%" for a sliver); "–" for an empty whole. */
export function share(part: string, whole: string): string {
  const [p, w] = [BigInt(part), BigInt(whole)];
  if (w === 0n) return "–";
  const pct = (p * 100n) / w;
  return pct === 0n && p > 0n ? "< 1%" : `${pct}%`;
}

/** `part` over `whole` to one decimal, "50.8%"; "–" for an empty whole. */
export function rate(part: string, whole: string): string {
  const [p, w] = [BigInt(part), BigInt(whole)];
  if (w === 0n) return "–";
  const tenths = (p * 1_000n + w / 2n) / w;
  return `${tenths / 10n}.${tenths % 10n}%`;
}

/** `value` against `max` as a CSS width; a non-zero value never draws narrower than 2%. */
export function barWidth(value: string, max: string): string {
  const [v, m] = [BigInt(value), BigInt(max)];
  if (m === 0n || v === 0n) return "0%";
  const pct = Number((v * 10_000n) / m) / 100;
  return `${Math.max(pct, 2)}%`;
}

/** The lamports of `total` per item, rounded down; "0" when there is none. */
export const perItem = (total: string, items: string): string =>
  BigInt(items) === 0n ? "0" : (BigInt(total) / BigInt(items)).toString();

/** "4h ago", "12m ago", "3d ago" from `at` to `now` (both Unix seconds as strings); "–" without a time. */
export function ago(at: string | null, now: string): string {
  if (at === null) return "–";
  const s = Math.max(0, Number(now) - Number(at));
  if (s < 3_600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3_600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

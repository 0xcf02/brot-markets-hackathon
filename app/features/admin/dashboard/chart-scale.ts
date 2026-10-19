/**
 * Purpose: the arithmetic of the dashboard's bar chart (volume-chart.tsx), pure: which buckets to show (leading empty
 *          ones dropped, down to a floor per period, so a young program is not a row of nothing), each measure's value
 *          as a number, a clean axis (a step of 1 to 8 times a power of ten, four steps), the short labels on
 *          the axis and the bars, and each bucket's names in UTC (the axis, the tooltip, the screen reader).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { AdminBucket, AdminPeriod } from "@brot/sdk/schemas";

export type Measure = "volume" | "revenue" | "wallets";

/** The fewest buckets each period shows, however young the program is. */
const FLOOR: Record<AdminPeriod, number> = { day: 14, week: 8, month: 6 };
const LAMPORTS = 1e9;

const active = (b: AdminBucket) => b.volume !== "0" || b.wallets !== "0" || b.revenue !== "0";

/** The buckets from the first active one, or the last `FLOOR` of them when that is more. */
export function visible(buckets: readonly AdminBucket[], period: AdminPeriod): AdminBucket[] {
  const first = buckets.findIndex(active);
  const from = first < 0 ? buckets.length - FLOOR[period] : Math.min(first, buckets.length - FLOOR[period]);
  return buckets.slice(Math.max(0, from));
}

/** The bucket's value in the measure's unit: SOL for money, wallets for wallets. */
export const valueOf = (b: AdminBucket, m: Measure): number =>
  m === "wallets" ? Number(b.wallets) : Number(BigInt(m === "volume" ? b.volume : b.revenue)) / LAMPORTS;

/** The axis: a clean top above `max` and its four steps (whole steps for counts). */
export function axis(max: number, whole: boolean): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: whole ? 4 : 1, ticks: whole ? [0, 1, 2, 3, 4] : [0, 0.25, 0.5, 0.75, 1] };
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 3, 4, 5, 6, 8, 10]
    .map((f) => f * power)
    .find((s) => s >= raw && (!whole || Number.isInteger(s)));
  const size = step ?? Math.ceil(raw);
  const ticks = [0, 1, 2, 3, 4].map((i) => Number((i * size).toPrecision(12)));
  return { top: ticks[4], ticks };
}

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** "0", "0.25", "12.5", "1.2K": an axis tick or a bar's label, without its unit. */
export function short(value: number): string {
  if (value >= 1_000) return compact.format(value);
  if (value >= 100) return String(Math.round(value));
  if (value >= 1) return String(Number(value.toFixed(2)));
  return value === 0 ? "0" : String(Number(value.toPrecision(2)));
}

const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options });
const MONTH = utc({ month: "short" });
const MONTH_YEAR = utc({ month: "short", year: "numeric" });
const LONG_MONTH = utc({ month: "long", year: "numeric" });
const DAY = utc({ month: "short", day: "numeric" });
const WEEKDAY = utc({ weekday: "short", month: "short", day: "numeric" });

/** The axis label of a bucket: the year on the first label shown and in January, the month on the first and the 1st. */
export function tickLabel(start: string, period: AdminPeriod, first: boolean): string {
  const at = new Date(Number(start) * 1_000);
  if (period === "month") return first || at.getUTCMonth() === 0 ? MONTH_YEAR.format(at) : MONTH.format(at);
  if (period === "week" || first || at.getUTCDate() === 1) return DAY.format(at);
  return String(at.getUTCDate());
}

/** The bucket's full name, for the tooltip and the screen reader. */
export function bucketName(start: string, period: AdminPeriod): string {
  const at = new Date(Number(start) * 1_000);
  if (period === "month") return LONG_MONTH.format(at);
  if (period === "week") return `Week of ${DAY.format(at)}`;
  return WEEKDAY.format(at);
}

/** Every `stride`-th axis label fits in `width` pixels at about 46 px a label. */
export const strideFor = (bars: number, width: number): number => Math.max(1, Math.ceil((bars * 46) / width));

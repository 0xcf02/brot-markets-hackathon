/**
 * Purpose: the pieces the creation box's search reads out of what a person types (search.ts): a deadline ("30 days",
 *          "2 weeks", "1 month", and since the question catalogue "15 min", "1h", "4 hours", down to v5's 15-minute
 *          floor), a move in percent ("falls 5%", "+10%", "5 percent") and a plain number ("120000", "120k", "1.5m").
 *          Each returns the query without the piece, so a percent's or a duration's digits are never read as a target.
 *          Pure and local: the query is never sent or stored (D-j).
 * Version: 0.1.0 (taken out of search.ts 0.3.2, with the minutes, the hours and the percent)
 * Sprint:  19 (site: open a campaign); 34; the question catalogue (docs/product/QUESTION-CATALOGUE.md)
 */
import { linkDays } from "./prefill";

/** v5's shortest campaign (V5-PROGRAM-SPEC §5.4, `min_duration_secs`): a shorter "5 min" asks for 15. */
export const MIN_QUERY_SECS = 900;
/** The longest a typed duration may name, as the days a link may (LINK_DAYS.max). */
const MAX_QUERY_SECS = 9_999 * 86_400;

/**
 * "30 days", "30d", "2 weeks", "1 month": whole days from 1 (LINK_DAYS: no v5 maximum). "15 min", "90 minutes", "1h",
 * "4 hours", "1.5 h": seconds, from 15 minutes. A bare "m" stays a million ("1.5m"), never minutes.
 */
export function durationIn(query: string): { days?: number; secs?: number; rest: string } {
  const m = /(\d+(?:\.\d+)?)\s*(mins?|minutes?|h|hrs?|hours?|d|days?|w|weeks?|mo|months?)\b/.exec(query);
  if (!m) return { rest: query };
  const rest = query.slice(0, m.index) + query.slice(m.index + m[0].length);
  const n = Number(m[1]);
  const unit = m[2];
  if (unit.startsWith("mi") || unit.startsWith("h")) {
    const secs = Math.round(n * (unit.startsWith("mi") ? 60 : 3_600));
    return { secs: Math.min(MAX_QUERY_SECS, Math.max(MIN_QUERY_SECS, secs)), rest };
  }
  if (!Number.isInteger(n)) return { rest };
  const per = unit.startsWith("w") ? 7 : unit.startsWith("mo") ? 30 : 1;
  return { days: linkDays(n * per), rest };
}

/** "5%", "-5 %", "+10%", "5 percent", "5 pct": the size of the move and its sign when one was typed. */
export function percentIn(query: string): { pct?: number; sign?: "+" | "-"; rest: string } {
  const m = /([+-])?\s*(\d+(?:\.\d+)?)\s*(%|percent\b|pct\b)/.exec(query);
  if (!m) return { rest: query };
  const pct = Number(m[2]);
  const rest = query.slice(0, m.index) + query.slice(m.index + m[0].length);
  if (!(pct > 0)) return { rest };
  return { pct, sign: m[1] === "+" || m[1] === "-" ? m[1] : undefined, rest };
}

/**
 * A plain number in the query ("120000", "120,000", "0.5", "120k", "2m"), for the target field. A comma only groups
 * thousands, as in the field itself: "0,5" suggests no target rather than 5 (the Sprint 19 adversarial review, M5).
 */
export function numberIn(query: string): string | undefined {
  const match = /\d[\d,]*(?:\.\d+)?(\s*[km]\b)?/.exec(query);
  if (!match) return undefined;
  const typed = match[0].replace(/\s*[km]$/, "").replace(/,+$/, "");
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(typed)) return undefined;
  const plain = typed.replace(/,/g, "");
  if (!match[1]) return plain;
  const [whole, frac = ""] = plain.split(".");
  const zeros = match[1].trim() === "k" ? 3 : 6;
  if (frac.length > zeros) return undefined;
  return BigInt(whole + frac.padEnd(zeros, "0")).toString();
}

/**
 * A positive price as the target field takes it, to `digits` significant digits and never in exponent form: under
 * 1e-6 JavaScript writes "1.5e-7", which the field refuses, so it is written out. `away` rounds up or down instead of
 * to the nearest, so a target computed from a move never lands closer to the price than the move asked.
 */
export function plainPrice(value: number, digits: number, away?: "up" | "down"): string {
  let rounded = Number(value.toPrecision(digits));
  if (away) {
    // Twelve digits first, so float noise (119.90000000000001) never rounds a whole step away.
    const clean = Number(value.toPrecision(12));
    const scale = 10 ** (digits - 1 - Math.floor(Math.log10(clean)));
    rounded = Number(
      ((away === "up" ? Math.ceil(clean * scale) : Math.floor(clean * scale)) / scale).toPrecision(digits),
    );
  }
  if (rounded >= 1e-6) return String(rounded);
  const places = Math.min(20, digits - 1 - Math.floor(Math.log10(rounded)));
  return rounded.toFixed(places).replace(/0+$/, "");
}

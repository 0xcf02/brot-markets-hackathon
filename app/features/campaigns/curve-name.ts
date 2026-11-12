/**
 * Purpose: how a graduation campaign (`DbcGraduated`) names its curve in a sentence, a title and a rule: the reviewed
 *          name of content/account-names.json as written ("$BROT"); else the ticker its token's own metadata stores,
 *          as the SDK's `tickerOf` lets a screen print it, paired with the last four characters of the pool's address
 *          ("$TEST (…7Dny)"); else "Token (…7Dny)". The A-11 exception (TP §3.4.10): a launch curve is new by nature,
 *          so no team could review its name in time, and the ticker is the token creator's own text, so it never
 *          stands alone. Since Sprint 43 the suffix is the token's mint once it is read (the mint is the token's
 *          identity, §7.1), the pool's before then; `curveToken` gives the screens the token itself (TokenLabel). Pure.
 * Version: 0.2.0 (Sprint 43: the mint's suffix and the token for its label; 0.1.0, the curve's name)
 * Sprint:  the sixth kind's site, after 05; 43
 */
import { tickerOf } from "@brot/sdk/read";
import type { AccountName } from "@brot/sdk/schemas";

import type { TokenRef } from "../tokens/token-ref";

/** An address's last four characters, as the suffix writes them: "…7Dny". */
export const tailOf = (address: string): string => `…${address.slice(-4)}`;

/** What is known of a curve's token: its reviewed name, its symbol's raw bytes, its mint. */
export type CurveKnown = { reviewed?: string | null; symbol?: Uint8Array | null; mint?: string | null };

/** The curve's name: the reviewed one as written, else "$TICKER (…BAGS)", else "Token (…BAGS)"; the mint's suffix. */
export function curveName(pool: string, o: CurveKnown = {}): string {
  if (o.reviewed) return o.reviewed;
  const ticker = tickerOf(o.symbol);
  return `${ticker === null ? "Token" : `$${ticker}`} (${tailOf(o.mint ?? pool)})`;
}

/** The curve's token for its label, once its mint is known; null before. */
export const curveToken = (o: CurveKnown): TokenRef | null =>
  o.mint ? { mint: o.mint, ticker: tickerOf(o.symbol), reviewed: o.reviewed ?? null } : null;

/** The reviewed curve names, pool → name, from the names file's `curve` entries. */
export function reviewedCurves(names: readonly AccountName[]): ReadonlyMap<string, string> {
  return new Map(names.filter((n) => n.kind === "curve").map((n) => [n.address, n.name]));
}

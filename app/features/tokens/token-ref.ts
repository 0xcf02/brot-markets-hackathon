/**
 * Purpose: a token as the screens hold it (Sprint 43 §7.1): its mint (the identity), the ticker a screen may print
 *          (the SDK's `tickerOf`, or null) and its reviewed name (content/account-names.json, or null); and what a
 *          label calls it: the reviewed name, else "$TICKER", else "Token". Pure, so the sentence and the tests use it
 *          without React.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */

export type TokenRef = { mint: string; ticker: string | null; reviewed: string | null };

/** What a label calls the token: the reviewed name, else "$TICKER", else "Token". */
export const tokenTitle = (token: TokenRef): string =>
  token.reviewed ?? (token.ticker === null ? "Token" : `$${token.ticker}`);

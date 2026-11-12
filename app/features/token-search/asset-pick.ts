/**
 * Purpose: what a picked asset can be asked, pure (the opening box's first search, asset-search.tsx): a Pyth price
 *          opens a Price or a Closing price campaign on its feed; a token from the live list opens a Pool average on
 *          its pool (the price of a token with no Pyth feed: the program reads it only from the pool) or a Burn on its
 *          mint (the supply; the program takes only a classic SPL Token mint with its authority revoked, and the box
 *          checks it live). The other kinds read what no token of the list is: a Meteora pool or curve, a stake pool,
 *          a validator.
 * Version: 0.1.0
 * Sprint:  43 (finding a token by its ticker), outside the plan: the founder's "todas as perguntas" (2026-11-12)
 */
import type { Feed, Token } from "./model";

export type AssetQuestion = "price" | "close" | "average" | "burn";

export type Picked = { feed: Feed } | { token: Token; pool: string };

/** What the box fills for a question: the kind and, by kind, the feed or the account. */
export type AssetPick = { kind: AssetQuestion; feedHex?: string; account?: string };

export function questionsOf(picked: Picked): readonly AssetQuestion[] {
  return "feed" in picked ? ["price", "close"] : ["average", "burn"];
}

export function pickOf(picked: Picked, kind: AssetQuestion): AssetPick {
  if ("feed" in picked) return { kind, feedHex: picked.feed.id };
  return { kind, account: kind === "burn" ? picked.token.mint : picked.pool };
}

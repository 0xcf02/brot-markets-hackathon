/**
 * Purpose: the indexer's pot routes (Sprint 50, lane qs; shapes in ./pot-shapes.ts), matched by routes.ts before its 404:
 *          `/api/v1/pots/:address?opening=` and `/api/v1/pots?closed=&limit=&offset=` (pots.ts), `/api/v1/wallets/:address/
 *          pot-entries?limit=&before=` and `/api/v1/pot-wins/:key` (pot-wallet.ts). All GET, additive, read only; an unknown
 *          parameter, a bad address, number or cursor is a 400, as everywhere else. Returns `undefined` for any other path.
 *          Since Sprint 51, `/api/v1/pot-openings?limit=&offset=` (pot-openings.ts), the read API's, not forwarded.
 * Version: 0.2.0 (Sprint 51: `pot-openings`; 0.1.0)
 * Sprint:  50 (lane qs: the pot); 51
 */
import type { Store } from "../db/store";
import { POT_OPENINGS_PARAMS, potOpeningsAnswer } from "./pot-openings";
import { POTS_PARAMS, potAnswer, potsAnswer } from "./pots";
import { potWinAnswer, walletPotsPage } from "./pot-wallet";
import { freshness } from "./queries";
import { addressOf, params, Refusal, whole } from "./refusal";
import { parseCursor } from "./wallet-pages";

/**
 * A wallet's pot rows carry the question's names (ten subjects, eight answers at the widest): 500 of them at their
 * widest are 2.6 MB, over the read API's 1,048,576-byte cap (tests/pot-wins.test.ts measures it), so a page is at most 150
 * (0.78 MB with a fifth to spare); a new per-row field must keep that test passing or lower this.
 */
const PAGE_DEFAULT = 100;
const PAGE_MAX = 150;

export function potRoute(store: Store, parts: readonly string[], url: URL): unknown {
  const [, , head, id, tail] = parts;
  if (head === "pots" && parts.length === 3) return potsAnswer(store, params(url, POTS_PARAMS));
  // Sprint 51: the openings' two facts for the read API's leaderboard (not forwarded to the public).
  if (head === "pot-openings" && parts.length === 3) return potOpeningsAnswer(store, params(url, POT_OPENINGS_PARAMS));
  if (head === "pots" && id && parts.length === 4) return potAnswer(store, id, params(url, ["opening"]));
  if (head === "pot-wins" && id && parts.length === 4) {
    params(url, []);
    return potWinAnswer(store, id);
  }
  if (head === "wallets" && id && tail === "pot-entries" && parts.length === 5) {
    const q = params(url, ["limit", "before"]);
    const wallet = addressOf(id);
    const text = q.get("before");
    const before = text === undefined ? null : parseCursor(text);
    if (text !== undefined && before === null)
      throw new Refusal(400, "bad_parameter", "before must be a next_before this route gave");
    const limit = whole(q.get("limit"), "limit", 1, PAGE_MAX) ?? PAGE_DEFAULT;
    return { ...freshness(store), wallet, ...walletPotsPage(store, wallet, { limit, before }) };
  }
  return undefined;
}

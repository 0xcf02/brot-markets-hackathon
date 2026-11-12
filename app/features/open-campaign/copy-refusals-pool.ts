/**
 * Purpose: the refusals of a pool-average campaign's account and window (Sprint 43 section 3.2, checks 1 to 9; the
 *          program's errors 6288 to 6296), one message each, in the creation box's words, beside copy-refusals.ts's.
 *          The kind's limits (its liquidity floor, its age, its window) are config parameters, so the messages name
 *          them in words and the box shows the numbers it read.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind's site)
 */
import type { BrotErrorName } from "@brot/sdk/read";

import type { RefusalCopy, RefusalPlace } from "./copy-refusals";

const fixed = (place: RefusalPlace, tag: string, text: string): RefusalCopy => ({ place, tag, text: () => text });

export const POOL_REFUSALS: Partial<Record<BrotErrorName, RefusalCopy>> = {
  PoolNotTrading: fixed(
    "account",
    "Swaps off",
    "This pool takes no swaps now: its swaps are off, or it hasn't opened yet.",
  ),
  PoolQuoteNotAllowed: fixed(
    "account",
    "Quote refused",
    "This pool isn't one token against SOL or against USDC. Pool-average campaigns read pools quoted in SOL or in USDC only.",
  ),
  PoolRecordMismatch: fixed(
    "after",
    "Pool changed",
    `These aren't the accounts this pool names. Reload the page and try again.`,
  ),
  PoolMintNotAllowed: fixed(
    "account",
    "Token refused",
    "This pool's token isn't a plain one: a Token-2022 token with anything but its name and icon can't back a campaign.",
  ),
  PoolMintAuthorityLive: fixed(
    "account",
    "Authority live",
    "Someone can still mint or freeze this pool's token. Pool-average campaigns need both authorities revoked.",
  ),
  PoolTooShallow: fixed(
    "account",
    "Too little liquidity",
    "This pool holds less than the liquidity the program asks for this kind, counted in US$ on both sides.",
  ),
  PoolTooYoung: fixed(
    "account",
    "Too new",
    "This pool opened too recently. The program asks for a pool open for a few days.",
  ),
  PoolRecordTooShort: fixed(
    "account",
    "No recent record",
    "This pool's price record doesn't reach back ten minutes, so the program can't take its recent average. Try again once someone has swapped in it.",
  ),
  WindowTooShort: fixed(
    "deadline",
    "Window too short",
    "The time between entries closing and the deadline is shorter than the program asks for this kind. Pick a later deadline: a day at least.",
  ),
};

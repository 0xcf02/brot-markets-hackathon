/**
 * Purpose: the feeds a kind 19 question may name as a price subject on devnet (QUESTION-FORMATS-SPEC 1.0.3 section 8.2;
 *          the program lane's fix round, `feeds/index.rs` `RECORDABLE`): only those Brot records there, by their index in
 *          the devnet list, so a page offers no feed the program refuses (`FeedNotOnList`). BONK and WIF are not among
 *          them, so question 54 is not offered on devnet [FD 2026-11-24].
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 *
 * No page offers a kind 19 opening yet: the creation box opens no kind 19 campaign (open-campaign/kind-name.ts). This
 * list is what such a box offers, held to the program's by tests/site/cake-feeds.test.ts.
 */
import { feedLabel, feedsOf, RECORDABLE_FEEDS_DEVNET } from "@brot/sdk/read";

export type CakeFeed = { index: number; hex: string; symbol: string; label: string };

/** The devnet feeds a kind 19 price subject may name, in the list's order. */
export const cakePriceFeeds = (): CakeFeed[] =>
  RECORDABLE_FEEDS_DEVNET.flatMap((index: number) => {
    const entry = feedsOf("devnet")[index];
    return entry ? [{ index, hex: entry[0], symbol: entry[1], label: feedLabel(entry[1]) }] : [];
  });

/**
 * Purpose: what the keeper's Cake rules (cake-rules.ts, which re-exports each) say of a feed and of a house demonstration: the hex
 *          of a feed id (Hermes' and the SDK's form), the devnet build's recordable price feeds (`feeds/index.rs`'s `RECORDABLE`,
 *          lane qp's fix round at `27c3e70f`: the devnet list's indexes 0, 1, 2, 3, 4, 5, 9, 12 and 17, the feeds Brot's key fetches
 *          from Pyth's service; the keeper names no other) and a Cake's house-demonstration flag (section 7.9: no Crumbs, no ranking,
 *          no My wins). Moved out of cake-rules.ts in Sprint 51 to keep it under 200 lines.
 * Version: 0.1.0
 * Sprint:  47 (lane qs); 50; 51
 */
import { DEVNET_FEEDS, QUESTION_CONSTANTS, type Cake } from "@brot/sdk/read";

/** A house demonstration's Cake (section 7.9): no Crumbs, no ranking, no My wins. */
export const isHouseDemo = (cake: Pick<Cake, "flags">) => (cake.flags & QUESTION_CONSTANTS.CAKE_FLAG_HOUSE_DEMO) !== 0;

/** Hex of a feed id, lower case, no prefix (Hermes' and the SDK's form). */
export const feedHex = (feedId: ArrayLike<number>) =>
  Array.from(feedId, (b) => b.toString(16).padStart(2, "0")).join("");

export const RECORDABLE_DEVNET_INDEXES = [0, 1, 2, 3, 4, 5, 9, 12, 17] as const;
export const recordableDevnetFeeds = (): ReadonlySet<string> =>
  new Set(RECORDABLE_DEVNET_INDEXES.map((i) => DEVNET_FEEDS[i]![0].replace(/^0x/, "").toLowerCase()));

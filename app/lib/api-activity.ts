/**
 * Purpose: the types of a campaign's activity as the read API forwards it from the indexer (Sprint 08): one item, and a page
 *          of them, oldest first. Types only; ./api-client.ts re-exports them, where they were before it passed 200 lines.
 * Version: 0.1.0 (moved out of ./api-client.ts, unchanged)
 * Sprint:  08 (indexer, API, relay and points); 49's fix round
 */

/** One item of a campaign's activity on the indexer (Sprint 08): an entry, a settlement, or another event by name. */
export type ActivityItem =
  | { type: "entry"; block_time: string | null; seq: string; baker: string; side: "yes" | "no"; amount: string }
  | {
      type: "settlement";
      block_time: string | null;
      recipient: string;
      role: "baker" | "creator" | "opener";
      paid: string;
    }
  | { type: "event"; block_time: string | null; name: string };

/** A page of a campaign's activity, oldest first; `next_before` asks for the page before it, null on the first. */
export type ActivityPage = {
  as_of_slot: string;
  chain_time: string | null;
  campaign: string;
  opening: number;
  items: ActivityItem[];
  next_before: string | null;
};

/**
 * Purpose: the evidence table `feed_history` (A-4; TP §3.5 "Evidence tables", §4; Sprint 08 DoD "Evidence and
 *          snapshots"): every update of the sponsored Pyth account of each feed with a price campaign whose result is
 *          not final yet (open, in review or contested), the account the program reads. Read at `finalized` through
 *          `getMultipleAccounts` (100 a call), decoded by the SDK (`readPriceUpdate`: owner, layout, feed and full
 *          verification checked; anything else is refused and named, never stored), kept once per publish time
 *          (`INSERT OR IGNORE`). It judges a void inside the review window and is the reference for T8. RPC cannot
 *          rebuild it, so the rebuild never writes it and the nightly snapshot (snapshot.ts) carries it.
 * Version: 0.2.0 (RPC round 3, 2026-11-23: accounts in hand stored with no read, and only the accounts named read;
 *          0.1.1, 2026-11-18: the report names the accounts read, for the feed wake)
 * Sprint:  08 (indexer, API, relay and points); RPC round 3
 *
 * Cadence: since 2026-11-18, a change of any account read wakes the loop (feed-wake.ts subscribes to the accounts this
 * report names), so every write is seen as it lands, two pushes 15 s apart included. INDEXER_FEED_POLL_MS (15 s) is
 * the cadence while a subscription is down, and 120 s the safety net while they are live. Before that, one read every
 * 15 s saw every devnet write, 62 to 64 s apart then (knowledge-base/tecnologia/pyth-leitor-de-preco.md), but missed
 * some on mainnet, rewritten every 5 to 11 s.
 *
 * Since RPC round 3 (2026-11-23) a turn can be handed accounts already in hand (`given`: a notification's bytes at
 * `finalized`, feed-wake.ts), which pass the same decoder and the same `INSERT OR IGNORE` as a read's, and told which
 * watched accounts still need a read (`mustRead`); without either, every watched account is read, as before.
 */
import { address, getBase64Encoder } from "@solana/kit";
import { isRefusal, readPriceUpdate, sponsoredPriceAddress, type SolanaRpc } from "@brot/sdk/read";

import type { Store } from "./db/store";
import type { GivenAccount } from "./feed-wake";

export type FeedReport = {
  /** Feeds with a price campaign not final yet. */
  feeds: number;
  /** New updates written. */
  written: number;
  /** Feeds whose account was refused this time, by the reason's name. */
  refused: string[];
  /** The watched feeds' sponsored accounts: the ones feed-wake.ts subscribes to (since 2026-11-18). */
  accounts: string[];
  /** Round 3: the accounts read from the RPC this turn (the others came from notifications, or were not due). */
  read: string[];
};

export type RecordOptions = {
  /** Round 3: accounts in hand, by address, oldest first, stored with no read; an unwatched one is ignored. */
  given?: ReadonlyMap<string, readonly GivenAccount[]>;
  /** Round 3: which of the watched accounts to read; absent, all of them. */
  mustRead?: (accounts: readonly string[]) => readonly string[];
  /** Round 3's review: each account's publish time, as each update is decoded (feed-wake.ts tells live feeds). */
  published?: (account: string, publishTime: number) => void;
};

const BATCH = 100;

/** The feeds (hex ids) of price campaigns whose account exists and whose result is not final. */
export const watchedFeeds = (store: Store): string[] =>
  (
    store.db
      .query(
        `SELECT DISTINCT feed_id FROM campaigns
         WHERE kind = 'PriceTouch' AND closed = 0 AND status IN ('Open', 'InReview', 'Contested') ORDER BY feed_id`,
      )
      .all() as { feed_id: string }[]
  ).map((r) => r.feed_id);

export function createFeedRecorder(rpc: SolanaRpc, store: Store, timeoutMs: number) {
  const accounts = new Map<string, string>();
  const insert = store.db.prepare(
    `INSERT OR IGNORE INTO feed_history (feed_account, publish_time, price, conf, exponent, posted_slot)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const accountOf = async (feed: string) =>
    accounts.get(feed) ?? accounts.set(feed, (await sponsoredPriceAddress(feed)).toString()).get(feed)!;

  return {
    /**
     * One turn: the accounts in hand stored, then the watched accounts due a read (all, without `mustRead`) read at
     * `finalized`; a failed call throws, and nothing is written for it (what was in hand is already stored).
     */
    async record(o: RecordOptions = {}): Promise<FeedReport> {
      const feeds = watchedFeeds(store);
      const at = await Promise.all(feeds.map(accountOf));
      const feedOf = new Map(at.map((account, i) => [account, feeds[i]!]));
      const report: FeedReport = { feeds: feeds.length, written: 0, refused: [], accounts: at, read: [] };
      const keep = (account: string, held: GivenAccount | null) => {
        if (!held) return void report.refused.push("Missing");
        try {
          const r = readPriceUpdate(held.owner, held.data, feedOf.get(account)!);
          const time = Number(r.publishTime);
          const [price, conf, slot] = [r.price.toString(), r.conf.toString(), Number(r.postedSlot)];
          report.written += insert.run(account, time, price, conf, r.exponent, slot).changes;
          o.published?.(account, time);
        } catch (caught) {
          report.refused.push(isRefusal(caught) ? caught.errorName : "Undecodable");
        }
      };
      const given = o.given;
      if (given)
        store.tx(() => {
          for (const [account, list] of given) if (feedOf.has(account)) for (const held of list) keep(account, held);
        });
      const due = o.mustRead ? o.mustRead(at).filter((account) => feedOf.has(account)) : at;
      for (let i = 0; i < due.length; i += BATCH) {
        const slice = due.slice(i, i + BATCH);
        const { value } = await rpc
          .getMultipleAccounts(
            slice.map((a) => address(a)),
            { encoding: "base64", commitment: "finalized" },
          )
          .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
        store.tx(() =>
          value.forEach((account, j) =>
            keep(
              slice[j]!,
              account
                ? { owner: account.owner, data: new Uint8Array(getBase64Encoder().encode(account.data[0])) }
                : null,
            ),
          ),
        );
        report.read.push(...slice);
      }
      return report;
    },
  };
}

/**
 * Purpose: wakes the evidence table's recorder (feeds.ts) when a watched feed's sponsored account changes (the one
 *          devnet key on Helius's Free plan, 2026-11-18). There is one `accountNotifications` subscription at
 *          `finalized` per watched account, on one shared WebSocket, and each change pokes a waker (wake.ts). The
 *          recorder then reads every watched account at `finalized` as on its timer: nothing a notification carries is
 *          stored. While every watched account's subscription is live, the timer is only a safety net (120 s). While
 *          any is down, or nothing is watched, the recorder keeps its INDEXER_FEED_POLL_MS (15 s); with nothing watched
 *          that is a database query, no RPC. A write is seen as it lands, even two pushes 15 s apart, and reads drop
 *          from one every 15 s to one per write.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18)
 */
import { address, createSolanaRpcSubscriptions } from "@solana/kit";

import { createWaker, followLogs, type Subscribe } from "./wake";

/** The safety net while every watched account's subscription is live. */
export const FEED_SAFETY_MS = 120_000;

export type FeedWake = {
  /** Subscribes to these accounts, and drops the subscriptions of any account no longer listed. */
  watch(accounts: readonly string[]): void;
  /** True when something is watched and every watched account's subscription is live. */
  live(): boolean;
  /** Resolves on a watched account's change, or after the safety net while live and `pollMs` while not. */
  wait(pollMs: number): Promise<"timer" | "logs">;
  stop(): void;
};

/** One account's changes at `finalized` over `wsUrl` (a secret when it carries a key: never logged). */
export function accountSubscriber(wsUrl: string): (account: string) => Subscribe {
  const subscriptions = createSolanaRpcSubscriptions(wsUrl);
  return (account) => (signal) =>
    subscriptions
      .accountNotifications(address(account), { commitment: "finalized", encoding: "base64" })
      .subscribe({ abortSignal: signal });
}

export function createFeedWake(o: {
  subscriberOf: ((account: string) => Subscribe) | null;
  log: (fields: Record<string, unknown>) => void;
  minBackoffMs?: number;
  safetyMs?: number;
}): FeedWake {
  const waker = createWaker(1_000);
  const followed = new Map<string, { stop: AbortController; up: boolean }>();
  return {
    watch(accounts) {
      if (!o.subscriberOf) return;
      const wanted = new Set(accounts);
      for (const [account, f] of followed)
        if (!wanted.has(account)) {
          f.stop.abort();
          followed.delete(account);
        }
      for (const account of wanted) {
        if (followed.has(account)) continue;
        const f = { stop: new AbortController(), up: false };
        followed.set(account, f);
        void followLogs(o.subscriberOf(account), waker, {
          signal: f.stop.signal,
          minBackoffMs: o.minBackoffMs,
          log: (fields) => {
            if (fields.event === "logs-subscribed") f.up = true;
            if (fields.event === "logs-error") f.up = false;
            o.log({ ...fields, event: String(fields.event).replace(/^logs-/, "feed-ws-"), feeds: followed.size });
          },
        });
      }
    },
    live: () => followed.size > 0 && [...followed.values()].every((f) => f.up),
    wait(pollMs) {
      const live = followed.size > 0 && [...followed.values()].every((f) => f.up);
      return waker.wait(live ? (o.safetyMs ?? FEED_SAFETY_MS) : pollMs);
    },
    stop() {
      for (const f of followed.values()) f.stop.abort();
      followed.clear();
    },
  };
}

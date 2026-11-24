/**
 * Purpose: wakes the evidence table's recorder (feeds.ts) when a watched feed's sponsored account changes (the one
 *          devnet key on Helius's Free plan, 2026-11-18). There is one `accountNotifications` subscription at
 *          `finalized` per watched account, on one shared WebSocket, and each change pokes a waker (wake.ts). While
 *          every watched account's subscription is live, the timer is only a safety net (120 s). While any is down, or
 *          nothing is watched, the recorder keeps its INDEXER_FEED_POLL_MS (15 s); with nothing watched that is a
 *          database query, no RPC.
 *          Since RPC round 3 (2026-11-23) a notification's bytes are kept (`take`): they are the account at
 *          `finalized`, as a read at `finalized` gives it, so the recorder stores them instead of reading every watched
 *          account again (one getMultipleAccounts per write, about 1,150 a day). `mustRead` names what still needs a
 *          read: everything when the wake was the timer or a subscription is down, as before; otherwise only an
 *          account with no notification and no read for the safety net's 120 s, or none since its subscription was
 *          opened or reopened after a failure, when a write can have passed unseen. A feed that is not written, such
 *          as one whose prices stopped, is therefore still read every 120 s, and a newly watched account at once.
 *          Since the review, a notification wake also reads every live feed (a publish time in the last 10 minutes)
 *          that did not notify within 5 s of it, so a live account whose subscription went quiet while another kept
 *          notifying is still read at every write, as before round 3, in the same one getMultipleAccounts; and a
 *          routine renewal of a quiet subscription (wake.ts, every 5 minutes) marks its account for a read.
 * Version: 0.3.0 (round 3's review: live feeds, renewals; 0.2.0, round 3: the notifications' bytes, `mustRead`;
 *          0.1.0, 2026-11-18)
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18; round 3, 2026-11-23)
 */
import { address, createSolanaRpcSubscriptions, getBase64Encoder } from "@solana/kit";

import { createWaker, followLogs, type Subscribe } from "./wake";

/** The safety net while every watched account's subscription is live. */
export const FEED_SAFETY_MS = 120_000;
/** At most this many notifications of one account are kept between two turns of the recorder (the newest). */
export const NOTES_KEPT = 32;
/** A watched account that notified this long before a notification wake counts as notified with it. */
export const NOTE_WINDOW_MS = 5_000;
/** A feed whose last known publish time is this recent is live: a wake by another feed reads it too (the review). */
export const LIVE_FEED_SECS = 600;

/** An account's owner and bytes, as a notification or a read gives them. */
export type GivenAccount = { owner: string; data: Uint8Array };

export type FeedWake = {
  /** Subscribes to these accounts, and drops the subscriptions of any account no longer listed. */
  watch(accounts: readonly string[]): void;
  /** True when something is watched and every watched account's subscription is live. */
  live(): boolean;
  /** Resolves on a watched account's change, or after the safety net while live and `pollMs` while not. */
  wait(pollMs: number): Promise<"timer" | "logs">;
  /** The notifications' accounts since the last take, oldest first, by address; and a fresh start. */
  take(): Map<string, GivenAccount[]>;
  /** Which of `accounts` need a read after a wake for `woke` ("start", "timer" or "logs"). */
  mustRead(accounts: readonly string[], woke: string): string[];
  /** These accounts were just read. */
  read(accounts: readonly string[]): void;
  /** The review: an account's latest publish time stored (unix seconds), which tells a live feed from a dead one. */
  published(account: string, publishTime: number): void;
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

/** A base64 account notification's owner and bytes (Kit's shape: `{ context, value: { owner, data: [b64, "base64"] } }`). */
export function accountOfNote(note: unknown): GivenAccount | null {
  const value = (note as { value?: { owner?: unknown; data?: unknown } } | null)?.value;
  const data = value?.data;
  if (!value || typeof value.owner !== "string" || !Array.isArray(data)) return null;
  if (typeof data[0] !== "string" || data[1] !== "base64") return null;
  return { owner: value.owner, data: new Uint8Array(getBase64Encoder().encode(data[0])) };
}

export function createFeedWake(o: {
  subscriberOf: ((account: string) => Subscribe) | null;
  log: (fields: Record<string, unknown>) => void;
  minBackoffMs?: number;
  safetyMs?: number;
  now?: () => number;
  /** The tests only: wake.ts's quiet renewal (5 minutes). */
  quietMs?: number;
}): FeedWake {
  const now = o.now ?? Date.now;
  const safetyMs = o.safetyMs ?? FEED_SAFETY_MS;
  const waker = createWaker(1_000);
  const followed = new Map<string, { stop: AbortController; up: boolean }>();
  let notes = new Map<string, GivenAccount[]>();
  /** When each account was last seen whole (a kept notification or a read); absent: it needs a read. */
  const seen = new Map<string, number>();
  /** When each account last notified, and its latest publish time stored (the review: live feeds). */
  const noted = new Map<string, number>();
  const publishedAt = new Map<string, number>();
  const live = () => followed.size > 0 && [...followed.values()].every((f) => f.up);
  return {
    watch(accounts) {
      if (!o.subscriberOf) return;
      const wanted = new Set(accounts);
      for (const [account, f] of followed)
        if (!wanted.has(account)) {
          f.stop.abort();
          followed.delete(account);
          notes.delete(account);
          seen.delete(account);
          noted.delete(account);
          publishedAt.delete(account);
        }
      for (const account of wanted) {
        if (followed.has(account)) continue;
        const f = { stop: new AbortController(), up: false };
        followed.set(account, f);
        void followLogs(o.subscriberOf(account), waker, {
          signal: f.stop.signal,
          minBackoffMs: o.minBackoffMs,
          quietMs: o.quietMs,
          // The review: a write may pass in a renewal's gap of a moment, so the account is read again.
          onRenewed: () => seen.delete(account),
          onNote: (note) => {
            const given = accountOfNote(note);
            if (!given) return void seen.delete(account);
            const kept = notes.get(account) ?? notes.set(account, []).get(account)!;
            kept.push(given);
            if (kept.length > NOTES_KEPT) kept.shift();
            seen.set(account, now());
            noted.set(account, now());
          },
          log: (fields) => {
            // Opened, or opened again after a failure: a write may have passed while it was closed, so read it.
            if (fields.event === "logs-subscribed") {
              f.up = true;
              seen.delete(account);
            }
            if (fields.event === "logs-error") f.up = false;
            o.log({ ...fields, event: String(fields.event).replace(/^logs-/, "feed-ws-"), feeds: followed.size });
          },
        });
      }
    },
    live,
    wait: (pollMs) => waker.wait(live() ? safetyMs : pollMs),
    take() {
      const out = notes;
      notes = new Map();
      return out;
    },
    mustRead(accounts, woke) {
      if (woke !== "logs" || !live()) return [...accounts];
      const at = now();
      // The review: a live feed that did not notify with this wake is read too (its subscription may have gone quiet
      // while another kept notifying), as every notification read every account before round 3; a dead feed (no
      // publish time in LIVE_FEED_SECS) only on the safety net.
      const liveFeed = (a: string) => at / 1_000 - (publishedAt.get(a) ?? -Infinity) <= LIVE_FEED_SECS;
      const quiet = (a: string) => at - (noted.get(a) ?? -Infinity) > NOTE_WINDOW_MS;
      return accounts.filter((a) => {
        const last = seen.get(a);
        return last === undefined || at - last >= safetyMs || (liveFeed(a) && quiet(a));
      });
    },
    read(accounts) {
      const at = now();
      for (const a of accounts) seen.set(a, at);
    },
    published(account, publishTime) {
      if (publishTime > (publishedAt.get(account) ?? -Infinity)) publishedAt.set(account, publishTime);
    },
    stop() {
      for (const f of followed.values()) f.stop.abort();
      followed.clear();
    },
  };
}

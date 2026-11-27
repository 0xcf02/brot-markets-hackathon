/**
 * Purpose: wakes the price ledger's recorder when the sponsored SOL/USD account changes (the one devnet key on Helius's
 *          Free plan, 2026-11-18). An `accountNotifications` subscription at `finalized`, over the WebSocket twin of
 *          LEDGER_PRICE_RPC_URL, pokes the indexer's waker (services/indexer/src/wake.ts: coalesced pokes, backoff,
 *          renewal of a quiet socket). While the subscription is live the timer is only a safety net
 *          (LEDGER_PRICE_SAFETY_MS, 120 s). While it is down, the recorder polls at LEDGER_PRICE_POLL_MS (15 s), as
 *          before. Reads dropped from one every 15 s (5,760 a day) to one per write of the account (about one every 75
 *          to 90 s) plus the safety net. WebSocket traffic is billed by volume, about 2 credits per 0.1 MB.
 *          Since RPC round 3 (2026-11-23) the notification's bytes are kept (`take`): they are the account at
 *          `finalized`, as a read at `finalized` gives it, so after a notification wake the recorder stores them and
 *          reads nothing (about 1,150 reads a day less). After the timer, the safety net or the poll, it reads, as
 *          before.
 * Version: 0.2.0 (round 3: the notifications' bytes; 0.1.0, 2026-11-18)
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18; round 3, 2026-11-23)
 */
import { address, createSolanaRpcSubscriptions } from "@solana/kit";
import { SOL_USD_ACCOUNT } from "@brot/sdk/read";

import { accountOfNote, NOTES_KEPT, type GivenAccount } from "../../../indexer/src/feed-wake";
import { createWaker, followLogs, type Subscribe } from "../../../indexer/src/wake";

/** The sponsored SOL/USD account's changes at `finalized` over `wsUrl` (a secret: it carries the key; never logged). */
export function priceSubscriber(wsUrl: string): Subscribe {
  const subscriptions = createSolanaRpcSubscriptions(wsUrl);
  return (signal) =>
    subscriptions
      .accountNotifications(address(SOL_USD_ACCOUNT), { commitment: "finalized", encoding: "base64" })
      .subscribe({ abortSignal: signal });
}

export type PriceWake = {
  /** Whether the subscription is live now. */
  live(): boolean;
  /** Resolves on the next change of the account, or after `safetyMs` while live and `pollMs` while not. */
  wait(pollMs: number, safetyMs: number): Promise<"timer" | "logs">;
  /** Round 3: the notifications' accounts since the last take, oldest first (at most NOTES_KEPT); a fresh start. */
  take(): GivenAccount[];
};

/** Follows `subscribe` (none: the timer alone, as before) until `signal` aborts; logs as `price-ws-*` events. */
export function startPriceWake(o: {
  subscribe: Subscribe | null;
  signal: AbortSignal;
  log: (fields: Record<string, unknown>) => void;
  minBackoffMs?: number;
}): PriceWake {
  const waker = createWaker();
  let up = false;
  let notes: GivenAccount[] = [];
  if (o.subscribe)
    void followLogs(o.subscribe, waker, {
      signal: o.signal,
      minBackoffMs: o.minBackoffMs,
      onNote: (note) => {
        const given = accountOfNote(note);
        if (!given) return;
        notes.push(given);
        if (notes.length > NOTES_KEPT) notes.shift();
      },
      log: (fields) => {
        if (fields.event === "logs-subscribed") up = true;
        if (fields.event === "logs-error") up = false;
        o.log({ ...fields, event: String(fields.event).replace(/^logs-/, "price-ws-") });
      },
    });
  return {
    live: () => up,
    wait: (pollMs, safetyMs) => waker.wait(up ? safetyMs : pollMs),
    take() {
      const out = notes;
      notes = [];
      return out;
    },
  };
}

/**
 * Purpose: wakes the price ledger's recorder when the sponsored SOL/USD account changes (the one devnet key on Helius's
 *          Free plan, 2026-11-18). An `accountNotifications` subscription at `finalized`, over the WebSocket twin of
 *          LEDGER_PRICE_RPC_URL, pokes the indexer's waker (services/indexer/src/wake.ts: coalesced pokes, backoff,
 *          renewal of a quiet socket). The recorder then reads at `finalized` exactly as on its timer: nothing a
 *          notification carries is stored. While the subscription is live the timer is only a safety net
 *          (LEDGER_PRICE_SAFETY_MS, 120 s). While it is down, the recorder polls at LEDGER_PRICE_POLL_MS (15 s), as
 *          before. Reads drop from one every 15 s (5,760 a day) to one per write of the account (about one every 75 to
 *          90 s) plus the safety net. WebSocket traffic is billed by volume, about 2 credits per 0.1 MB.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, 2026-11-18)
 */
import { address, createSolanaRpcSubscriptions } from "@solana/kit";
import { SOL_USD_ACCOUNT } from "@brot/sdk/read";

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
  if (o.subscribe)
    void followLogs(o.subscribe, waker, {
      signal: o.signal,
      minBackoffMs: o.minBackoffMs,
      log: (fields) => {
        if (fields.event === "logs-subscribed") up = true;
        if (fields.event === "logs-error") up = false;
        o.log({ ...fields, event: String(fields.event).replace(/^logs-/, "price-ws-") });
      },
    });
  return { live: () => up, wait: (pollMs, safetyMs) => waker.wait(up ? safetyMs : pollMs) };
}

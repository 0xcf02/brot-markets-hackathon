/**
 * Purpose: counts the RPC methods a client sends, by name (RPC round 3, 2026-11-23), so a service can log one line a
 *          minute of what it asked and the one devnet key's bill can be split by service. Every method is billed one
 *          credit on that key (Helius's dashboard, 2026-11-18), so the counts are the credits. A count is taken when
 *          the request leaves, answered or not: a failed call is billed too. The transport only reads the payload's
 *          `method`; it changes nothing it hands over.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the one devnet key on Helius's Free plan, RPC round 3, 2026-11-23)
 */
import type { RpcTransport } from "@solana/kit";

export type RpcCalls = {
  /** One more call of `method`. */
  count(method: string): void;
  /** The counts since the last take, by method, and a fresh start; `null` when there were none. */
  take(): Record<string, number> | null;
};

export function createRpcCalls(): RpcCalls {
  let counts = new Map<string, number>();
  return {
    count(method) {
      counts.set(method, (counts.get(method) ?? 0) + 1);
    },
    take() {
      if (counts.size === 0) return null;
      const out = Object.fromEntries(counts);
      counts = new Map();
      return out;
    },
  };
}

/** The JSON-RPC method of a request payload (one request, or each of a batch); "unknown" for anything else. */
export function methodsOf(payload: unknown): string[] {
  const one = (p: unknown) =>
    p !== null && typeof p === "object" && typeof (p as { method?: unknown }).method === "string"
      ? (p as { method: string }).method
      : "unknown";
  return Array.isArray(payload) ? payload.map(one) : [one(payload)];
}

/** `transport`, each request's methods counted in `calls` before it is handed over unchanged. */
export const withCallCount =
  (transport: RpcTransport, calls: RpcCalls): RpcTransport =>
  <TResponse>(request: Parameters<RpcTransport>[0]) => {
    for (const method of methodsOf(request.payload)) calls.count(method);
    return transport<TResponse>(request);
  };

/**
 * Purpose: the RPC client of "My entries" and "My campaigns": the site's RPC (NEXT_PUBLIC_RPC_URL), each request waiting
 *          and trying again while the endpoint answers 429 (Too Many Requests) instead of failing the whole read. The
 *          public devnet RPC counts each IP's requests over 10-second windows and one wallet's history is dozens of
 *          reads, so a wallet with a long history met the limit and saw "Can't reach Solana" on both pages. The waits
 *          (about 1, 2, 4 and 8 seconds, a little random so parallel reads do not come back together) outlast one
 *          window; any other error, or a fifth 429, fails as before. Each read gets its own client tied to a signal, so
 *          a read the page no longer wants (another wallet, the page left) stops instead of spending the limit.
 *          Since Sprint 53's fix round a request made on a signal that is already aborted is never sent (the kit's transport only
 *          listens for an abort that comes later), and `stopped(rpc)` tells a look's loops that their reader was let go.
 * Version: 0.2.0 (Sprint 53: no request after the abort, `stopped`; 0.1.1 bigints as plain numbers, bug #10; 0.1.0, the creator's page)
 * Sprint:  the creator's page (after Sprint 19's creation box); bug #10 (2026-11-17); 53 (red team L1)
 */
import {
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  isSolanaError,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type RpcTransport,
} from "@solana/kit";
import { withPlainIntegers, type SolanaRpc } from "@brot/sdk/read";

/** The waits before each new try, in milliseconds: a request goes out at most once more than this list is long. */
export const WAITS_MS = [1_000, 2_000, 4_000, 8_000] as const;

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

/** Resolves after `ms`; rejects at once with the signal's reason when it aborts. */
export const sleep: Sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });

/** Whether the endpoint refused the request for its rate limit. */
export const tooManyRequests = (error: unknown): boolean =>
  isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) && error.context.statusCode === 429;

/** `transport`, sending a request again after each wait of WAITS_MS (±25%) while the answer is 429. */
export function patient(
  transport: RpcTransport,
  options: { signal?: AbortSignal; sleep?: Sleep; random?: () => number; waits?: readonly number[] } = {},
): RpcTransport {
  const { signal, sleep: wait = sleep, random = Math.random, waits = WAITS_MS } = options;
  return async <TResponse>(config: Parameters<RpcTransport>[0]) => {
    const request = { ...config, signal: config.signal ?? signal };
    for (let attempt = 0; ; attempt++) {
      // Sprint 53 (red team L1): a read that starts after its signal aborted is refused here, not sent.
      if (request.signal?.aborted) throw request.signal.reason;
      try {
        return await transport<TResponse>(request);
      } catch (error) {
        if (attempt >= waits.length || !tooManyRequests(error)) throw error;
        await wait(waits[attempt]! * (0.75 + random() / 2), request.signal);
      }
    }
  };
}

/**
 * A client for `url` whose requests wait out the rate limit (`waits`, `WAITS_MS` unless given: `[]` sends each request once), and stop when `signal` aborts; its bigints go out as plain
 * numbers, as the site's main client's do (the SDK's withPlainIntegers: an extension's BigInt toJSON, bug #10).
 */
export const patientRpc = (url: string, signal?: AbortSignal, waits?: readonly number[]): SolanaRpc =>
  readsStopWith(
    createSolanaRpcFromTransport(patient(withPlainIntegers(createDefaultRpcTransport({ url })), { signal, waits })),
    signal,
  );

const STOPS = new WeakMap<object, AbortSignal>();

/** Ties a reader to the signal that stops it, so a look's loops can ask `stopped`. Returns the reader. */
export function readsStopWith<T extends object>(rpc: T, signal: AbortSignal | undefined): T {
  if (signal) STOPS.set(rpc, signal);
  return rpc;
}

/** Whether the reader's signal has aborted (its page or wallet is gone): a loop of reads ends instead of walking its page. */
export const stopped = (rpc: object): boolean => STOPS.get(rpc)?.aborted === true;

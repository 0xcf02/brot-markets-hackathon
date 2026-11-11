/**
 * Purpose: a list the site reads with `getProgramAccounts` (v5-reads.ts: a campaign's added prizes, a wallet's
 *          vouchers), tried again after a refusal or a failure (Sprint 36 fix lane s36f2; the Phase 4 re-run): the relay
 *          refuses a list beyond its client's bucket (services/rpc/src/list-gate.ts) with a 429, and a baker opening a
 *          few campaigns in a few seconds met that refusal, which hid the voucher box. Any failure is tried again after
 *          each wait of LIST_WAITS_MS, four tries over about five seconds, and then thrown, so the box can say the list
 *          could not be loaded and offer to try again (list-failed.tsx). A signal that aborts (another wallet, the page
 *          left) stops the waits at once. Pure: the waits are passed in by the tests.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), fix lane s36f2
 */

/** The waits before each new try, in milliseconds: a list is asked at most once more than this list is long. */
export const LIST_WAITS_MS = [500, 1_500, 3_000] as const;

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

export type RetryOptions = { signal?: AbortSignal; sleep?: Sleep; waits?: readonly number[] };

/** `read`, asked again after each wait while it throws; the last failure is thrown, and an abort stops it at once. */
export async function withRetries<T>(read: (signal?: AbortSignal) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const { signal, sleep: wait = sleep, waits = LIST_WAITS_MS } = options;
  for (let attempt = 0; ; attempt++) {
    try {
      return await read(signal);
    } catch (error) {
      if (signal?.aborted || attempt >= waits.length) throw error;
      await wait(waits[attempt], signal);
    }
  }
}

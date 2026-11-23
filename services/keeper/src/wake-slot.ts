/**
 * Purpose: the slot our Pyth pusher's POST /wake carries (RPC round 3's review, finding 1, 2026-11-23). A paced keeper
 *          cycles on that signal, but a node a slot behind the write still answers with the account's previous bytes:
 *          the prefilter then finds nothing, the pace says quiet, and the touching write is read again only after its
 *          60 s proof life. So the signal carries the slot the push landed in, and the cycle's head batch is read with
 *          `minContextSlot` set to the highest slot signalled since the last cycle. A node that has not reached it
 *          answers "Minimum context slot has not been reached" (JSON-RPC -32016): the read is tried again after a
 *          second, a few times, then read without the bound, and the cycle stays at the 15 s cadence (`behind`).
 *          A body that is not a slot, or one implausibly far ahead of the last cycle's, is ignored (the poke stays).
 * Version: 0.1.0
 * Sprint:  outside the roadmap (RPC round 3's review, 2026-11-23)
 */
import { isSolanaError, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_MIN_CONTEXT_SLOT_NOT_REACHED } from "@solana/kit";

/** A /wake body longer than this is not read (a slot is at most 16 digits). */
export const WAKE_BODY_MAX = 64;
/** A signalled slot more than this ahead of the last cycle's is ignored: about 20 minutes of devnet slots. */
export const SLOT_LEAD_MAX = 5_000;
/** Reads in all while the node is behind the slot, a second apart. */
export const SLOT_TRIES = 4;
export const SLOT_PAUSE_MS = 1_000;

/** The slot a /wake body names, or null: digits only, a safe positive integer, not too far past `lastSlot`. */
export function wakeSlot(body: string, lastSlot: number | null): number | null {
  const text = body.trim();
  if (!/^\d{1,16}$/.test(text)) return null;
  const slot = Number(text);
  if (!Number.isSafeInteger(slot) || slot <= 0) return null;
  if (lastSlot !== null && slot > lastSlot + SLOT_LEAD_MAX) return null;
  return slot;
}

/** The node's "Minimum context slot has not been reached", as Kit raises it. */
export const isSlotBehind = (error: unknown): boolean =>
  isSolanaError(error, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_MIN_CONTEXT_SLOT_NOT_REACHED);

/**
 * `read` with `minContextSlot`, tried again after `pauseMs` while the node is behind it, `tries` times in all; then
 * once without it, `behind: true`. Without a slot, one plain read. Any other error is thrown as it came.
 */
export async function readAtSlot<T>(
  read: (minContextSlot?: bigint) => Promise<T>,
  minContextSlot: bigint | null | undefined,
  o: { tries?: number; pauseMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ value: T; behind: boolean }> {
  if (minContextSlot === null || minContextSlot === undefined) return { value: await read(), behind: false };
  const [tries, pauseMs] = [o.tries ?? SLOT_TRIES, o.pauseMs ?? SLOT_PAUSE_MS];
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      return { value: await read(minContextSlot), behind: false };
    } catch (error) {
      if (!isSlotBehind(error)) throw error;
      if (attempt < tries) await sleep(pauseMs);
    }
  }
  return { value: await read(), behind: true };
}

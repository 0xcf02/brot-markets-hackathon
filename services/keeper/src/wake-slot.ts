/**
 * Purpose: the slot our Pyth pusher's POST /wake carries (RPC round 3's review, finding 1, 2026-11-23). A paced keeper
 *          cycles on that signal, but a node a slot behind the write still answers with the account's previous bytes:
 *          the prefilter then finds nothing, the pace says quiet, and the touching write is read again only after its
 *          60 s proof life. So the signal carries the slot the push landed in, and the cycle's head batch is read with
 *          `minContextSlot` set to the highest slot signalled since the last cycle. One bounded read only: a node that
 *          has not reached the slot answers "Minimum context slot has not been reached" (JSON-RPC -32016), and the
 *          batch is then read once without the bound and the cycle marked `behind`, so the next one runs at the 15 s
 *          cadence and reads the write inside its 60 s. /wake has no secret, so a forged slot costs one refused read and
 *          one 15 s cycle, never a loop of retries. A body that is not a slot, or one implausibly far ahead of the last
 *          cycle's, is ignored (the poke stays). /wake is routed only with KEEPER_PACE=on (`wakeFor`).
 * Version: 0.2.0 (the second review: one bounded try, `wakeFor`; 0.1.0)
 * Sprint:  outside the roadmap (RPC round 3's review, 2026-11-23)
 */
import { isSolanaError, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_MIN_CONTEXT_SLOT_NOT_REACHED } from "@solana/kit";

/** A /wake body longer than this is not read (a slot is at most 16 digits). */
export const WAKE_BODY_MAX = 64;
/** A signalled slot more than this ahead of the last cycle's is ignored: about 20 minutes of devnet slots. */
export const SLOT_LEAD_MAX = 5_000;

/** The slot a /wake body names, or null: digits only, a safe positive integer, not too far past `lastSlot`. */
export function wakeSlot(body: string, lastSlot: number | null): number | null {
  const text = body.trim();
  if (!/^\d{1,16}$/.test(text)) return null;
  const slot = Number(text);
  if (!Number.isSafeInteger(slot) || slot <= 0) return null;
  if (lastSlot !== null && slot > lastSlot + SLOT_LEAD_MAX) return null;
  return slot;
}

/** The /wake handler: absent (the route answers 404) unless the pace is on. */
export function wakeFor(
  pace: unknown,
  poke: (slot: number | null) => void,
  lastSlot: () => number | null,
): ((body: string) => void) | undefined {
  return pace ? (body) => poke(wakeSlot(body, lastSlot())) : undefined;
}

/** The node's "Minimum context slot has not been reached", as Kit raises it. */
export const isSlotBehind = (error: unknown): boolean =>
  isSolanaError(error, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_MIN_CONTEXT_SLOT_NOT_REACHED);

/**
 * `read` with `minContextSlot`, once; a node behind it is read once more without it, `behind: true`. Without a slot,
 * one plain read. Any other error is thrown as it came.
 */
export async function readAtSlot<T>(
  read: (minContextSlot?: bigint) => Promise<T>,
  minContextSlot: bigint | null | undefined,
): Promise<{ value: T; behind: boolean }> {
  if (minContextSlot === null || minContextSlot === undefined) return { value: await read(), behind: false };
  try {
    return { value: await read(minContextSlot), behind: false };
  } catch (error) {
    if (!isSlotBehind(error)) throw error;
  }
  return { value: await read(), behind: true };
}

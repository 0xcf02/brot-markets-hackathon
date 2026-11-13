/**
 * Purpose: one baker's settled entry in one campaign, read from the chain in the browser (no request to Brot carries
 *          the wallet): the history of that baker's `Entry` address, newest first, whose last write is the settlement
 *          (it closes the Entry) and whose older writes are the joins. Read in pages of 25, four transactions at a
 *          time, and only as far as needed: the joins are read only when something came back, and stop at the
 *          entry's first join. A settled read never changes, so it is kept for the page's life.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { address, signature as toSignature } from "@solana/kit";
import { entryAddress, type DecodedEvent, type SolanaRpc } from "@brot/sdk/read";

import { eventsIn } from "@/features/my-entries/events-in";
import { receivedOf, walkWin, type Win } from "./model";

const PAGE = 25;
const PAGES = 4;
const AT_ONCE = 4;

export type EntryRead = {
  /** `EntrySettled.amount + turbo_amount`, or `null` before a settlement is found. */
  received: bigint | null;
  /** The program wrote this baker's events at the address: the wallet entered. */
  touched: boolean;
  /** The settled entry with every join counted; `null` before a settlement, or when its joins could not all be read. */
  win: Win | null;
};

const NONE: EntryRead = { received: null, touched: false, win: null };
const kept = new Map<string, EntryRead>();

const ours = (e: DecodedEvent, campaign: string, baker: string) => {
  const data = e.data as { campaign?: string; baker?: string };
  return data.campaign === campaign && data.baker === baker;
};

async function signatures(rpc: SolanaRpc, at: string, before?: string) {
  const config = before ? { limit: PAGE, before: toSignature(before) } : { limit: PAGE };
  const listed = await rpc.getSignaturesForAddress(address(at), { ...config, commitment: "confirmed" }).send();
  return listed.map((s) => ({ signature: s.signature as string, landed: s.err === null }));
}

/** What settled `baker`'s entry in `campaign`, what went into it, and whether the wallet entered at all. */
export async function readEntryWin(rpc: SolanaRpc, campaign: string, baker: string): Promise<EntryRead> {
  const key = `${campaign}:${baker}`;
  const hit = kept.get(key);
  if (hit) return hit;
  const at = await entryAddress(address(campaign), address(baker));
  const events: DecodedEvent[] = [];
  let unread = false;
  let before: string | undefined;
  let ended = false;
  for (let page = 0; page < PAGES && !ended; page++) {
    const listed = await signatures(rpc, at, before);
    ended = listed.length < PAGE;
    before = listed.at(-1)?.signature;
    const landed = listed.filter((s) => s.landed).map((s) => s.signature);
    for (let i = 0; i < landed.length; i += AT_ONCE) {
      const batch = await Promise.all(landed.slice(i, i + AT_ONCE).map((sig) => eventsIn(rpc, sig)));
      for (const found of batch) {
        // Transactions come newest first; a transaction's own events are reversed to match.
        if (found === null) unread = true;
        else events.push(...found.filter((e) => ours(e, campaign, baker)).reverse());
      }
      const walk = walkWin(events, campaign, baker);
      // The settlement is the Entry's last write: none in the newest batch means none yet.
      if (!walk.win && page === 0 && i === 0 && events.length > 0) return { ...NONE, touched: true };
      // Nothing came back: no win, so the joins need not be read (the win stays `null`, the amount is known).
      if (walk.win && (walk.complete || receivedOf(walk.win) === 0n)) return keep(key, walk.win, walk.complete, unread);
    }
  }
  const walk = walkWin(events, campaign, baker);
  if (!walk.win) {
    const read = { ...NONE, touched: events.length > 0 };
    if (!unread) kept.set(key, read);
    return read;
  }
  // The history ended (every join was read) or ran past the pages read (the sums would be short).
  return keep(key, walk.win, ended, unread);
}

/** Drops the kept reads (tests, which reuse campaign addresses across worlds). */
export const forgetReads = (): void => kept.clear();

function keep(key: string, win: Win, whole: boolean, unread: boolean): EntryRead {
  const read = { received: receivedOf(win), touched: true, win: whole && !unread ? win : null };
  if (!unread) kept.set(key, read);
  return read;
}

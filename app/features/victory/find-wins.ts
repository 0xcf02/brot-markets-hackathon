/**
 * Purpose: the connected wallet's recent wins this browser has not shown, for the site-wide notification
 *          (win-watch.tsx): the wallet's newest transactions (one page of `getSignaturesForAddress`; a settlement
 *          always names the baker's wallet, SOL or USDC), keeping the program's `EntrySettled` events that paid it;
 *          then, for the newest unseen ones, the whole win from the Entry address's history (read.ts) and the closed
 *          campaign from the read API (the newest page of every closed campaign, the same answer for everyone, else
 *          that campaign's own list). Nothing sent to Brot names the wallet; the chain reads are the browser's own,
 *          as My entries' are. A transaction that paid nothing is remembered for the tab's life, so a later look
 *          reads only what is new. A look says whether it was whole, so one cut short by the RPC's rate limit is
 *          tried again soon (the founder's test of 2026-11-16 got no notification while the relay refused reads).
 * Version: 0.2.1 (Sprint 54: `closedLookup` sends no second request once let go; 0.2.0, a look says whether it was whole; 0.1.0, the first search)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100); 54
 */
import type { SolanaRpc } from "@brot/sdk/read";
import type { ClosedCampaign } from "@brot/sdk/schemas";

import { listClosedCampaigns } from "@/lib/closed-api";
import { eventsIn } from "@/features/my-entries/events-in";
import { stopped } from "@/features/my-entries/patient-rpc";
import { isWin, type Win } from "./model";
import { readEntryWin } from "./read";
import { pruneAtLookStart, wasSeen } from "./seen";
import { listSignatures, type SignaturesOnce } from "./signatures";

const PAGE = 20;
const AT_ONCE = 4;
/** Wins announced in one look, newest first. */
export const AT_MOST = 2;

export type FoundWin = { campaign: string; win: Win; item: ClosedCampaign };
export type Paid = { campaigns: string[]; missed: number };
export type Look = { wins: FoundWin[]; complete: boolean };
/** The closed campaign at an address (its newest closed opening), or `null` when none is closed yet. */
export type Lookup = (campaign: string) => Promise<ClosedCampaign | null>;

const quietKey = (wallet: string) => `brot-win-quiet:${wallet}`;
const quietOf = (wallet: string): Set<string> => {
  try {
    return new Set(JSON.parse(window.sessionStorage.getItem(quietKey(wallet)) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
};
const keepQuiet = (wallet: string, quiet: Set<string>) => {
  try {
    window.sessionStorage.setItem(quietKey(wallet), JSON.stringify([...quiet].slice(-PAGE * 5)));
  } catch {
    // Storage off: the next look reads the page again.
  }
};

/**
 * The campaigns whose settlement paid `wallet` something, newest first, from its newest transactions, and how many of
 * those transactions could not be read now.
 */
export async function paidCampaigns(
  rpc: SolanaRpc,
  wallet: string,
  signatures: SignaturesOnce = () => listSignatures(rpc, wallet),
): Promise<Paid> {
  const listed = await signatures();
  const quiet = quietOf(wallet);
  const unread = listed.filter((s) => s.err === null && !quiet.has(s.signature)).map((s) => s.signature as string);
  const paid: string[] = [];
  let missed = 0;
  for (let i = 0; i < unread.length; i += AT_ONCE) {
    // The wallet let go of the look (Sprint 53, red team L1): the rest of the page is not asked, and the look says it was not whole.
    if (stopped(rpc)) return { campaigns: paid, missed: missed + unread.length - i };
    const batch = unread.slice(i, i + AT_ONCE);
    const read = await Promise.all(batch.map((signature) => eventsIn(rpc, signature)));
    batch.forEach((signature, j) => {
      const events = read[j];
      // Not readable now: tried again at the next look, never guessed.
      if (!events) return void (missed += 1);
      let pays = false;
      for (const e of events) {
        if (e.name !== "EntrySettled" || e.data.baker !== wallet) continue;
        if (e.data.amount + e.data.turboAmount === 0n) continue;
        pays = true;
        if (!paid.includes(e.data.campaign)) paid.push(e.data.campaign);
      }
      if (!pays) quiet.add(signature);
    });
  }
  keepQuiet(wallet, quiet);
  return { campaigns: paid, missed };
}

/** The settlement falls inside this opening's life (an address can carry campaigns one after another). */
export function settledIn(win: Win, item: ClosedCampaign): boolean {
  const at = win.settledAt;
  if (at === null) return true;
  if (at < BigInt(item.opens_at)) return false;
  return item.closed_at === null || at <= BigInt(item.closed_at);
}

/**
 * The newest wins `wallet` has not seen in this browser, at most `AT_MOST`, each with its closed campaign, and whether
 * the look was whole: `complete` is false when a read was refused (the RPC's rate limit) or a paid campaign is not in
 * the read API yet, so the caller looks again soon instead of at its next round.
 */
export async function findWins(
  rpc: SolanaRpc,
  wallet: string,
  lookup: Lookup,
  signatures?: SignaturesOnce,
): Promise<Look> {
  // Sprint 54 (privacy L1): the flags older than 90 days go at the start of the look, even when no paid campaign asks `wasSeen`.
  pruneAtLookStart();
  const paid = await paidCampaigns(rpc, wallet, signatures);
  const wins: FoundWin[] = [];
  let complete = paid.missed === 0;
  for (const campaign of paid.campaigns) {
    if (wins.length >= AT_MOST) break;
    if (wasSeen(campaign, wallet)) continue;
    if (stopped(rpc)) return { wins, complete: false };
    const entry = await readEntryWin(rpc, campaign, wallet).catch(() => null);
    // The settlement paid this wallet, so a missing win is a read cut short: looked at again soon.
    if (!entry?.win) complete = false;
    if (!entry?.win || !isWin(entry.win)) continue;
    if (stopped(rpc)) return { wins, complete: false };
    // Not closed yet (the live page shows it), or the indexer has not caught up: looked at again soon.
    const item = await lookup(campaign);
    if (!item) complete = false;
    if (!item || !settledIn(entry.win, item)) continue;
    wins.push({ campaign, win: entry.win, item });
  }
  return { wins, complete };
}

const newestAt = (items: readonly ClosedCampaign[], campaign: string): ClosedCampaign | null =>
  items
    .filter((i) => i.campaign === campaign)
    .reduce<ClosedCampaign | null>((a, b) => (a && BigInt(a.closed_slot) >= BigInt(b.closed_slot) ? a : b), null);

/**
 * The read API's lookup: one read of the newest closed campaigns for the look, then a campaign's own list if needed. `gone` is true once
 * the look was let go of (the wallet left): the second request is not sent then (Sprint 54, the Sprint 53 delta red team's L6; the first is
 * the look's shared one, started before anything could be let go, and is never repeated).
 */
export function closedLookup(gone: () => boolean = () => false): Lookup {
  let newest: Promise<readonly ClosedCampaign[]> | null = null;
  return async (campaign) => {
    newest ??= listClosedCampaigns({ limit: 100 }).then(
      (page) => page.items,
      () => [],
    );
    const hit = newestAt(await newest, campaign);
    if (hit || gone()) return hit;
    const own = await listClosedCampaigns({ campaign, limit: 100 }).catch(() => null);
    return own ? newestAt(own.items, campaign) : null;
  };
}

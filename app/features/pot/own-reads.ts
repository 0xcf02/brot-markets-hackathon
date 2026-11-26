/**
 * Purpose: what a wallet's own pot rows read (Sprint 51; ./own-pots.ts builds them), bounded for the free RPC plan, and none of it
 *          with the wallet in a path or a query: the open pots' list and, as far as the wallet's settled entries need, the closed
 *          pots' (the read API's `GET /pots?closed=&limit=&offset=`, wallet-free), then one `getMultipleAccounts` per 100 of the
 *          wallet's `PotEntry` addresses of the open pots (the wallet is in those RPC request bodies, as in every read of its own
 *          accounts, never in a URL), and the chain's clock. The wallet's settled events come from the history this tab keeps
 *          (../my-entries/kept-history.ts), which costs nothing here when a campaign page read it already. `cost` counts every
 *          request, so a visit's price is known and tested.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { address } from "@solana/kit";
import {
  decodePotEntry,
  fetchRawMany,
  potEntryAddress,
  readChainTime,
  type DecodedEvent,
  type PotEntry,
  type SolanaRpc,
} from "@brot/sdk/read";
import type { PotSummary, PotWalletRow } from "@brot/sdk/schemas";

import { belongsToLive, closedOpeningOf, ownPotRows } from "./own-pots";

/** The one route this reads, from `createPotApi`'s client. */
export type PotListApi = {
  listPots(query: { closed?: boolean; limit?: number; offset?: number }): Promise<PotSummary[]>;
};

/** A page of a list, and how many pages of each list a visit reads at most (the free plan's bound). */
export const LIST_PAGE = 100;
export const OPEN_PAGES_MAX = 3;
export const CLOSED_PAGES_MAX = 5;
const KEYS_PER_CALL = 100;

export type OwnCost = { openPages: number; closedPages: number; accountCalls: number; clockReads: number };

/** Pages of a list until one comes back short or `max` pages are read. */
async function paged(api: PotListApi, closed: boolean, max: number, enough: (all: PotSummary[]) => boolean) {
  const all: PotSummary[] = [];
  let pages = 0;
  while (pages < max) {
    const page = await api.listPots({ closed, limit: LIST_PAGE, offset: pages * LIST_PAGE });
    pages += 1;
    all.push(...page);
    if (page.length < LIST_PAGE || enough(all)) break;
  }
  return { all, pages };
}

/** Whether a list was read to its bound with a full last page: there are older items that were not read. */
const cutOff = (read: { all: PotSummary[]; pages: number }, max: number) =>
  read.pages === max && read.all.length === max * LIST_PAGE;

/** How many answers a listed pot has: its names', else the books'. */
const answersOf = (s: PotSummary) => Math.max(s.names?.answer_count ?? 0, s.pools.length);

/**
 * The wallet's rows and the chain's time. `events` are the wallet's `PotEntrySettled` events from its history. Every closed page
 * after the first is read only while a settled event still has no closed opening to belong to and no pot on chain to fall back on.
 */
export async function readOwnPots(a: {
  rpc: SolanaRpc;
  api: PotListApi;
  wallet: string;
  events: readonly DecodedEvent[];
  /** Whether the page would show a listed pot to this wallet: a pot it hides is never read (its `PotEntry` accounts included). */
  shown?: (s: PotSummary) => boolean;
}): Promise<{ rows: PotWalletRow[]; now: bigint; cost: OwnCost; truncated: boolean }> {
  const cost: OwnCost = { openPages: 0, closedPages: 0, accountCalls: 0, clockReads: 0 };
  const settled = a.events.filter((e) => e.name === "PotEntrySettled");
  const fetched = await paged(a.api, false, OPEN_PAGES_MAX, () => false);
  const shown = a.shown ?? (() => true);
  const open = { ...fetched, all: fetched.all.filter((s) => s.phase !== "closed" && shown(s)) };
  cost.openPages = open.pages;
  const live = new Map(open.all.map((s) => [s.pot, s] as const));
  const hidden = new Set(fetched.all.filter((s) => !shown(s)).map((s) => s.pot));
  // An event needs a closed opening unless it belongs to the opening on chain (it landed after that opening's entries closed),
  // or its pot is one the page hides.
  const needs = (closed: readonly PotSummary[]) =>
    settled.some((e) => {
      const pot = e.data.pot as string;
      const l = live.get(pot);
      return !hidden.has(pot) && !(l && belongsToLive(e, l)) && !closedOpeningOf(pot, e.slot, closed);
    });
  // Closed pots are read newest first, and only while a settled event of a pot that is gone is not yet placed.
  const closed = needs([])
    ? await paged(a.api, true, CLOSED_PAGES_MAX, (all) => !needs(all))
    : { all: [] as PotSummary[], pages: 0 };
  cost.closedPages = closed.pages;
  const keys = await Promise.all(
    open.all.flatMap((s) =>
      Array.from({ length: answersOf(s) }, async (_, i) => ({
        pot: s.pot,
        at: await potEntryAddress(address(s.pot), address(a.wallet), i),
      })),
    ),
  );
  const entries = new Map<string, PotEntry[]>();
  for (let i = 0; i < keys.length; i += KEYS_PER_CALL) {
    const slice = keys.slice(i, i + KEYS_PER_CALL);
    const raws = await fetchRawMany(
      a.rpc,
      slice.map((k) => k.at),
    );
    cost.accountCalls += 1;
    raws.forEach((raw, j) => {
      if (!raw || raw.data.length === 0) return;
      const held = entries.get(slice[j]!.pot) ?? [];
      held.push(decodePotEntry(raw));
      entries.set(slice[j]!.pot, held);
    });
  }
  const chain = await readChainTime(a.rpc);
  cost.clockReads = 1;
  const rows = ownPotRows({ open: open.all, closed: closed.all, entries, events: settled });
  // Past the bounds a wallet's older rows are not read: the page says so (fix round item 6).
  const truncated = cutOff(fetched, OPEN_PAGES_MAX) || (closed.pages === CLOSED_PAGES_MAX && needs(closed.all));
  return { rows, now: chain.unixTimestamp, cost, truncated };
}

/**
 * Purpose: the wallet's history of this tab, shared (Sprint 51): "My entries", "My campaigns" and "My wins" kept one history per
 *          wallet in this tab (use-my-entries.ts) so going from one page to the other reads only what is new; the pots' own
 *          surfaces (../pot/use-own-pots.ts) read the same one, because a pot's settled entry exists only in a wallet's
 *          transactions (`History.pots`). Two readers that ask for the same page of the same history at the same time share one
 *          read (`readOnce`), so a visit to a page that shows both campaigns and pots reads the wallet's transactions once.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import type { SolanaRpc } from "@brot/sdk/read";

import { readWalletHistory, type History } from "./history";

/** Each wallet's history read in this tab, newest use last; a few wallets at most. */
const READ = new Map<string, History>();
const WALLETS = 8;

/** The history this tab has read for `wallet`, or `undefined`. */
export const keptHistory = (wallet: string): History | undefined => READ.get(wallet);

/** Keeps `history` as the wallet's, the newest use last. */
export function keepHistory(wallet: string, history: History): void {
  READ.delete(wallet);
  READ.set(wallet, history);
  if (READ.size > WALLETS) READ.delete(READ.keys().next().value as string);
}

const FLIGHTS = new Map<string, Promise<History>>();

/**
 * `readWalletHistory`, once at a time per wallet, page and starting point: a second caller with the same arguments while the
 * first is reading gets the first's answer; if that read fails (the first caller's client was cut), the second caller reads again
 * once with its own client, so one surface leaving a page never fails the other's read (fix round, diff audit L5).
 */
export function readOnce(
  rpc: SolanaRpc,
  wallet: string,
  prior: History,
  options: { limit?: number; newest?: boolean } = {},
): Promise<History> {
  const key = `${wallet}|${prior.seen.length}|${prior.unread.length}|${prior.before ?? ""}|${options.newest ? "n" : "o"}|${options.limit ?? ""}`;
  const flying = FLIGHTS.get(key);
  // A second caller shares the first's read, but never its fate: the first caller's client may be cut (its tab left the page, its
  // signal aborted) while this one's is not, so a shared read that fails is read again once with this caller's own client.
  if (flying) return flying.catch(() => readWalletHistory(rpc, wallet, prior, options));
  const read = readWalletHistory(rpc, wallet, prior, options).finally(() => FLIGHTS.delete(key));
  FLIGHTS.set(key, read);
  return read;
}

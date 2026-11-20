/**
 * Purpose: the campaign accounts that still exist, read for the points rule (Sprint 08): each address whose latest
 *          opening the events do not show closed, through `getMultipleAccounts` at `finalized`, 100 a call, and the
 *          chain's own clock. Each account is decoded by the SDK (owner, length, tag and version checked; anything
 *          else is left out) and judged by `campaignNow` at chain time, exactly as the read API's leaderboard judges
 *          its snapshot, so the two give the same points. Every call has a timeout. Since the RPC credit cut of
 *          2026-11-18 the Clock sysvar is the first key of the first call, not a call of its own: an idle tick is one
 *          call, and the clock is read at `finalized` with the accounts it judges, at their slot.
 * Version: 0.2.0 (2026-11-18: the Clock in the batch)
 * Sprint:  08 (indexer, API, relay and points); RPC credit cut, 2026-11-18
 */
import { address, getBase64Encoder, type Address } from "@solana/kit";
import {
  campaignNow,
  chainTimeOf,
  CLOCK_SYSVAR_ID,
  decodeCampaign,
  publicState,
  type Campaign,
  type CampaignNow,
  type ChainTime,
  type SolanaRpc,
} from "@brot/sdk/read";

import type { Store } from "./db/store";

export type Live = { chain: ChainTime; accounts: Map<string, Campaign>; now: Map<string, CampaignNow> };
export type ReadLive = (addresses: readonly string[]) => Promise<Live>;

const BATCH = 100;

/** Reads the clock and the live accounts through `rpc`, the Clock sysvar first. */
export function liveReader(rpc: SolanaRpc, timeoutMs: number): ReadLive {
  return async (addresses) => {
    const keys = [CLOCK_SYSVAR_ID, ...addresses];
    const read: ({ owner: Address; data: Uint8Array } | null)[] = [];
    for (let i = 0; i < keys.length; i += BATCH) {
      const slice = keys.slice(i, i + BATCH);
      const { value } = await rpc
        .getMultipleAccounts(
          slice.map((a) => address(a)),
          { encoding: "base64", commitment: "finalized" },
        )
        .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
      for (const account of value)
        read.push(
          account && { owner: account.owner, data: new Uint8Array(getBase64Encoder().encode(account.data[0])) },
        );
    }
    const [clock, ...campaigns] = read;
    if (!clock) throw new Error("the Clock sysvar is missing");
    const chain = chainTimeOf(clock.data);
    const accounts = new Map<string, Campaign>();
    campaigns.forEach((account, i) => {
      if (!account) return;
      try {
        accounts.set(addresses[i], decodeCampaign(account));
      } catch {
        // not a campaign of this program: left out, never read further
      }
    });
    const now = new Map([...accounts].map(([at, c]) => [at, campaignNow(c, publicState(c, chain))] as const));
    return { chain, accounts, now };
  };
}

/** The addresses whose latest opening is not closed: the accounts that may still exist. */
export const openAddresses = (store: Store): string[] =>
  (
    store.db
      .query(
        `SELECT address FROM campaigns c WHERE closed = 0
           AND opening = (SELECT max(opening) FROM campaigns WHERE address = c.address) ORDER BY address`,
      )
      .all() as { address: string }[]
  ).map((r) => r.address);

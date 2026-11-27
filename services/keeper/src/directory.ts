/**
 * Purpose: the keeper's campaign directory (RPC audit 2026-11-18, F1; the Helius Free plan): the campaigns the keeper
 *          watches are kept between cycles and read again by address in the cycle's head batch (chain.ts: one
 *          `getMultipleAccounts` with the config, the Clock, the balances, and every address the last cycle read beside
 *          them), instead of listing the program every cycle. The listing (`getProgramAccounts`) stays the authority:
 *          at the first cycle; in the cycle the config account's bytes move (a paid or credit opening moves
 *          `open_campaigns`, a finalize or a cancel too, and so does any other config change, so an opening and a
 *          finalize inside one cycle cannot cancel out); in the cycle the house opener's or a team key's lamports move
 *          (a house opening pays the campaign's rent from one of them and never moves the counter, `counts_as_open`,
 *          I7′); at least every `RELIST_MS`, or when the wall clock moved back; and in the cycle a known campaign reads
 *          back missing or not a campaign (a close). Those keys, named by the last cycle's config, ride in the same
 *          head batch: no rule costs a call of its own. The first cycle lists before its head batch, so that batch
 *          reads every campaign's vault and metric account; it keeps no stamp, so the second cycle lists again after
 *          its head batch and nothing opened between the first listing and the first read is missed. The rules are the
 *          read API's (services/api/src/snapshot-carry.ts).
 * Version: 0.2.0 (the config's bytes and the openers' lamports, not the counter alone; 0.1.0, the RPC audit)
 * Sprint:  RPC audit, 2026-11-18
 */
import { getBase64Decoder, type Address } from "@solana/kit";
import { decodeCampaign, teamOf, type FetchedAccount, type GlobalConfig, type SolanaRpc } from "@brot/sdk/read";

import { listAllCampaigns, type OpenCampaign } from "./campaigns";

/** The longest the directory goes without listing the program. */
export const RELIST_MS = 300_000;

/** An account as the head batch read it (chain.ts's `Held`). */
export type HeadAccount = FetchedAccount & { lamports: bigint };
type Head = ReadonlyMap<string, HeadAccount | null>;

const NO_KEY = "11111111111111111111111111111111";

/** The keys a house opening debits (`house_open_campaign`: the house opener or a team key pays the rent). */
export const openersOf = (config: GlobalConfig | null): string[] =>
  config ? [...new Set<string>([config.roles.houseOpener, ...teamOf(config)])].filter((k) => k !== NO_KEY) : [];

/** The config account as the head batch read it: its owner and every byte. */
const stampOf = (raw: FetchedAccount | null) => (raw ? `${raw.owner}:${getBase64Decoder().decode(raw.data)}` : "none");

/** The openers' lamports as the head batch read them. */
const watchedOf = (openers: readonly string[], head: Head) =>
  openers.map((k) => `${k}:${head.get(k)?.lamports ?? "none"}`).join(",");

export type Directory = {
  /** Starts a cycle: the addresses its head batch reads beside the fixed ones (the openers, the known campaigns, and
   *  what the last cycle wanted; what this cycle wants is collected anew for the next), and the first cycle's listing. */
  startCycle(rpc: SolanaRpc): Promise<{ hints: string[]; first: OpenCampaign[] | null }>;
  /** Addresses the next cycle's head batch reads (this cycle's vaults and metric accounts, a step's own reads). */
  want(addresses: readonly string[]): void;
  /** This cycle's campaigns: the first cycle's listing, a listing when due, otherwise decoded from the head batch. */
  campaigns(
    rpc: SolanaRpc,
    config: { raw: FetchedAccount | null; decoded: GlobalConfig | null },
    head: Head,
  ): Promise<{ campaigns: OpenCampaign[]; listed: boolean }>;
};

/** Every known campaign as the head batch read it, or `null` when one is missing or not a campaign any more. */
function fromHead(known: readonly Address[], head: Head): OpenCampaign[] | null {
  const read: OpenCampaign[] = [];
  for (const at of known) {
    const held = head.get(at);
    if (!held) return null; // closed (or never read): the listing answers
    try {
      read.push({ address: at, campaign: decodeCampaign(held) }); // the listing's loader: owner, size, tag, version
    } catch {
      return null;
    }
  }
  return read;
}

export function createDirectory(o: { relistMs?: number; now?: () => number } = {}): Directory {
  const relistMs = o.relistMs ?? RELIST_MS;
  const now = o.now ?? Date.now;
  let known: Address[] = [];
  let openers: string[] = [];
  let listedAt = Number.NEGATIVE_INFINITY;
  let last: { stamp: string; watched: string } | null = null;
  let first: OpenCampaign[] | null = null;
  let wanted = new Set<string>();
  async function list(rpc: SolanaRpc): Promise<OpenCampaign[]> {
    const listed = await listAllCampaigns(rpc);
    known = listed.map((c) => c.address);
    listedAt = now();
    return listed;
  }
  return {
    async startCycle(rpc) {
      const hints = [...openers, ...known, ...wanted];
      wanted = new Set();
      first = listedAt === Number.NEGATIVE_INFINITY ? await list(rpc) : null;
      return { hints, first };
    },
    want(addresses) {
      for (const at of addresses) wanted.add(at);
    },
    async campaigns(rpc, config, head) {
      const [stamp, watched, t] = [stampOf(config.raw), watchedOf(openers, head), now()];
      const moved = last === null || stamp !== last.stamp || watched !== last.watched;
      const due = moved || t < listedAt || t - listedAt >= relistMs;
      const read = first ?? (due ? null : fromHead(known, head));
      const campaigns = read ?? (await list(rpc)); // a failed listing changes nothing: the next cycle lists again
      // The first cycle keeps no stamp: its listing came before this batch, so the next cycle lists again.
      last = first === null ? { stamp, watched } : null;
      openers = openersOf(config.decoded);
      const listed = first !== null || read === null;
      first = null;
      return { campaigns, listed };
    },
  };
}

/**
 * Purpose: the read API's snapshot at one credit when nothing changed (the RPC credit cut of 2026-11-18): the same
 *          Snapshot as `takeSnapshot` (snapshot.ts, whose helpers it shares), from one `getMultipleAccounts` of [the
 *          Clock sysvar, the config, the keys that can open a house campaign, every campaign the last snapshot held]
 *          (snapshot-batch.ts), carrying the rest from the last snapshot. It lists the campaigns again
 *          (`getProgramAccounts`) on the first run, every five minutes, when the config's bytes moved (a paid or credit
 *          opening moves `open_campaigns`), when the house opener's or a team key's lamports moved (a house opening
 *          pays the campaign's rent and never moves the counter, I7′), and once more when a listing answered from a
 *          slot older than the batch's; the prize sponsors when a campaign's sponsor fields or the set of campaigns
 *          moved, or every five minutes; ProgramData's deploy slot every ten minutes, and on the next snapshot after a
 *          read that failed. A campaign the batch no longer finds was closed and leaves the rows, as it leaves the
 *          listing. `mark()` names what the history gate compares (history-gate.ts): the config's bytes and each
 *          campaign's address and `eventSeq`. A failed read throws, as `takeSnapshot`'s does, and keeps the carry.
 *          A listing hands an account the SDK refuses to `onUndecodable` (the `undecodable_event` alert of Sprint 46).
 * Version: 0.1.1 (merge of `main`: the refusal alerted; 0.1.0, 2026-11-18)
 * Sprint:  RPC credit cut, 2026-11-18 (the audit's F2); 46
 */
import {
  chainTimeOf,
  CLOCK_SYSVAR_ID,
  configAddress,
  decodeCampaign,
  decodeGlobalConfig,
  decodePrizeSponsor,
  teamOf,
  type Campaign,
  type GlobalConfig,
  type PrizeSponsor,
  type SolanaRpc,
} from "@brot/sdk/read";
import { getBase64Decoder, type Address } from "@solana/kit";

import { readBatch, type BatchAccount } from "./snapshot-batch";
import {
  configFields,
  listedAt,
  readDeploySlot,
  rowsOf,
  sponsorsOf,
  type OnUndecodable,
  type Snapshot,
} from "./snapshot";

/** How long a listing is trusted with no trigger, and how long a deploy slot is. */
export const RELIST_MS = 300_000;
export const DEPLOY_MS = 600_000;
const NO_KEY = "11111111111111111111111111111111";

type Carry = {
  addresses: readonly Address[];
  openers: readonly Address[];
  configStamp: string;
  watched: string;
  listedAt: number;
  relistAgain: boolean;
  sponsorKey: string;
  sponsorsAt: number;
  sponsorsAgain: boolean;
  sponsors: ReadonlyMap<string, readonly PrizeSponsor[]>;
  deploySlot: bigint | null;
  deployAt: number;
};

/** `every` ms passed since `at`, or the wall clock moved back. */
const due = (now: number, at: number, every: number) => now < at || now - at >= every;

const orNull = <T>(work: () => T): T | null => {
  try {
    return work();
  } catch {
    return null;
  }
};

/** The keys a house opening debits (`house_open_campaign`: the house opener or a team key pays the rent). */
const openersOf = (config: GlobalConfig | null): Address[] =>
  config ? [...new Set([config.roles.houseOpener, ...teamOf(config)])].filter((k) => k !== NO_KEY) : [];

const stampOf = (raw: BatchAccount | null) => (raw ? `${raw.owner}:${getBase64Decoder().decode(raw.data)}` : "none");

/**
 * A campaign's sponsor fields: a `PrizeSponsor` added or settled moves one of them in the same instruction, and a
 * campaign whose fields are all zero never had one, so its arrival or departure changes no sponsor.
 */
const sponsorFields = (c: Campaign) =>
  c.sponsorsCount === 0 && c.sponsorsOpen === 0 && c.sponsorPrizeLamports === 0n && c.sponsorPrizeReturned === 0n
    ? null
    : `${c.sponsorsCount}:${c.sponsorsOpen}:${c.sponsorPrizeLamports}:${c.sponsorPrizeReturned}`;

export type Snapshotter = { take(rpc: SolanaRpc): Promise<Snapshot>; mark(): string | null };

export function createSnapshotter(options: { now?: () => number; onUndecodable?: OnUndecodable } = {}): Snapshotter {
  const now = options.now ?? Date.now;
  let carry: Carry | null = null;
  let mark: string | null = null;

  async function take(rpc: SolanaRpc): Promise<Snapshot> {
    const t = now();
    const last = carry;
    const [openers, known] = [last?.openers ?? [], last?.addresses ?? []];
    const batch = await readBatch(rpc, [CLOCK_SYSVAR_ID, await configAddress(), ...openers, ...known]);
    const [clockRaw, configRaw] = batch.accounts;
    if (!clockRaw) throw new Error("the Clock sysvar is missing");
    const chain = chainTimeOf(clockRaw.data);
    const config = configRaw ? orNull(() => decodeGlobalConfig(configRaw)) : null;
    const configStamp = stampOf(configRaw ?? null);
    const watched = openers.map((k, i) => `${k}:${batch.accounts[2 + i]?.lamports ?? "none"}`).join(",");

    const relist =
      last === null ||
      last.relistAgain ||
      due(t, last.listedAt, RELIST_MS) ||
      configStamp !== last.configStamp ||
      watched !== last.watched;
    let campaigns: { pubkey: Address; value: Campaign }[];
    let relistAgain = false;
    if (relist) {
      const listing = await listedAt(rpc, "campaign", decodeCampaign, options.onUndecodable);
      [campaigns, relistAgain] = [listing.list, listing.slot < batch.slot];
    } else {
      const at = 2 + openers.length;
      campaigns = known.flatMap((pubkey, i) => {
        const raw = batch.accounts[at + i];
        const value = raw ? orNull(() => decodeCampaign(raw)) : null;
        return value ? [{ pubkey, value }] : []; // closed since the last snapshot: gone from the listing too
      });
    }
    const rows = rowsOf(campaigns, chain);

    const sponsorKey = rows
      .map((r) => [r.address, sponsorFields(r.campaign)] as const)
      .flatMap(([a, fields]) => (fields === null ? [] : [`${a}:${fields}`]))
      .join(",");
    const relistSponsors =
      last === null || last.sponsorsAgain || due(t, last.sponsorsAt, RELIST_MS) || sponsorKey !== last.sponsorKey;
    let sponsors = last?.sponsors ?? new Map<string, readonly PrizeSponsor[]>();
    let sponsorsAgain = false;
    if (relistSponsors) {
      const listing = await listedAt(rpc, "prizeSponsor", decodePrizeSponsor, options.onUndecodable);
      [sponsors, sponsorsAgain] = [sponsorsOf(listing.list), listing.slot < batch.slot];
    }

    const readDeploy = last === null || last.deploySlot === null || due(t, last.deployAt, DEPLOY_MS);
    const deploySlot = readDeploy ? await readDeploySlot(rpc) : last.deploySlot;

    carry = {
      ...{ addresses: rows.map((r) => r.address), openers: openersOf(config), configStamp, watched },
      ...{ listedAt: relist ? t : last!.listedAt, relistAgain },
      ...{ sponsorKey, sponsorsAt: relistSponsors ? t : last!.sponsorsAt, sponsorsAgain, sponsors },
      ...{ deploySlot, deployAt: readDeploy ? t : last!.deployAt },
    };
    mark = `${configStamp}|${rows.map((r) => `${r.address}:${r.campaign.eventSeq}`).join(",")}`;
    return {
      takenAt: new Date().toISOString(),
      asOfSlot: chain.slot,
      chain,
      rows,
      sponsors,
      ...configFields(config),
      deploySlot,
    };
  }

  return { take, mark: () => mark };
}

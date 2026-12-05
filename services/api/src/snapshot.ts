/**
 * Purpose: one read of the chain: every campaign account of the program, listed by its size and tag byte (Sprint 23:
 *          the v2 config is 1,024 bytes too) and decoded by the SDK (a wrong owner, tag or version is skipped), with
 *          its public state computed from the chain's own clock; since Sprint 31 every `PrizeSponsor` account the same
 *          way, by campaign, for the sponsors of the campaign's JSON; since Sprint 08's third part, whether the program
 *          halted entries (`GlobalConfig.operating_level`) and the slot of its last deploy (ProgramData), each read on
 *          its own: a failure leaves it unknown (null) and never fails the snapshot. Keeps no state; the store holds the
 *          last snapshot. The team label is the indexer's (team-labels.ts); the config's current team is read only for
 *          its fallback while the indexer has no label for an opening (the fix round). Since the RPC credit cut of
 *          2026-11-18 the service reads through snapshot-carry.ts, which shares the helpers below; `takeSnapshot`
 *          stays the whole read it is tested against.
 *          Since Sprint 46's fix round, an account listed with the program's size and tag that the SDK refuses (an enum
 *          value no variant names, a layout version it does not know) is still never shown, and is handed to
 *          `onUndecodable` for the `undecodable_event` alert (red team L3), by `takeSnapshot` and by the listings of
 *          snapshot-carry.ts alike.
 * Version: 0.4.1 (merge of `main`: 0.4.0, 2026-11-18, the shared helpers, `listedAt`, on top of 0.3.1, Sprint 46: the
 *          refusal alerted, `kind19On`; 0.3.0, Sprint 31: the prize sponsors; the config's team only as the label's
 *          fallback; 0.2.2, the config's team; 0.2.1, the tag byte; 0.2.0, the deploy slot)
 * Sprint:  08 (indexer and API, hackathon MVP; the third part); 23; 31 (the API DTOs); 46; 47 (lane qs); RPC credit
 *          cut, 2026-11-18
 *
 * Not in this slice: the "Closed because the outcome is knowable" state, which needs the metric account for each
 * campaign. Campaigns show Open until their entries close by time or epoch.
 */
import {
  accountFilters,
  configAddress,
  decodeCampaign,
  decodeGlobalConfig,
  decodePrizeSponsor,
  fetchRaw,
  OperatingLevel,
  PROGRAM_ID,
  publicState,
  readChainTime,
  readProgramDeploy,
  teamOf,
  type Campaign,
  type GlobalConfig,
  type PrizeSponsor,
  type PublicView,
  type SolanaRpc,
} from "@brot/sdk/read";
import { getBase64Encoder, type Address } from "@solana/kit";
import type { ChainTime } from "@brot/sdk/read";

export type Row = { address: Address; campaign: Campaign; view: PublicView };
export type Snapshot = {
  takenAt: string;
  asOfSlot: bigint;
  chain: ChainTime;
  rows: Row[];
  /** Each campaign's `PrizeSponsor` accounts still on-chain, by the campaign's address; absent in older tests. */
  sponsors?: ReadonlyMap<string, readonly PrizeSponsor[]>;
  /** The program halted entries (operating level not Normal); null or absent when its config was not read. */
  entriesHalted?: boolean | null;
  /**
   * The config's team keys in use now: only the fallback of a campaign's team label while the indexer has no label
   * for its opening (the fix round); null or absent when the config was not read.
   */
  team?: readonly Address[] | null;
  /** The slot of the program's last deploy (ProgramData); null or absent when it was not read. */
  deploySlot?: bigint | null;
  /** Sprint 47's fix round: kind 19's switch bit is on (the leaderboard names house demonstrations only then). */
  kind19On?: boolean;
};

/** The program's GlobalConfig (owner, length, tag and version checked); null if unread. */
export async function readConfig(rpc: SolanaRpc): Promise<GlobalConfig | null> {
  try {
    const raw = await fetchRaw(rpc, await configAddress());
    return raw ? decodeGlobalConfig(raw) : null;
  } catch {
    return null;
  }
}

/** The program's last deploy slot, from ProgramData's first 45 bytes; null if unread (a non-upgradeable test chain). */
export async function readDeploySlot(rpc: SolanaRpc): Promise<bigint | null> {
  try {
    return (await readProgramDeploy(rpc)).slot;
  } catch {
    return null;
  }
}

type ListedAccount = { pubkey: Address; account: { owner: Address; data: readonly [string, string] } };

/** An account of the program's size and tag that the SDK refused: its address, its kind and the refusal's name. */
export type OnUndecodable = (address: string, kind: string, error: string) => void;

/** Each listed account decoded by the SDK's loader; one it refuses is skipped, and named. */
function decodedList<T>(
  accounts: readonly ListedAccount[],
  kind: string,
  decode: (a: never) => T,
  onUndecodable?: OnUndecodable,
) {
  const out: { pubkey: Address; value: T }[] = [];
  for (const { pubkey, account } of accounts) {
    const data = new Uint8Array(getBase64Encoder().encode(account.data[0]));
    try {
      out.push({ pubkey, value: decode({ owner: account.owner, data } as never) });
    } catch (error) {
      // Not an account this build reads (an owner, a version, an enum value): skipped, never read further, named.
      onUndecodable?.(pubkey, kind, error instanceof Error ? error.name : "Error");
      continue;
    }
  }
  return out;
}

type Kind = "campaign" | "prizeSponsor";
const filtersOf = (kind: Kind) => [...accountFilters(kind)];

/** The program's accounts of one kind, each decoded by the SDK's loader; one it refuses is skipped, and named. */
async function listed<T>(rpc: SolanaRpc, kind: Kind, decode: (a: never) => T, onUndecodable?: OnUndecodable) {
  const accounts = await rpc.getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters: filtersOf(kind) }).send();
  return decodedList(accounts, kind, decode, onUndecodable);
}

/** The same listing with the slot the node answered at, which snapshot-carry.ts compares with its batch's. */
export async function listedAt<T>(rpc: SolanaRpc, kind: Kind, decode: (a: never) => T, onUndecodable?: OnUndecodable) {
  const { context, value } = await rpc
    .getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters: filtersOf(kind), withContext: true })
    .send();
  return { slot: context.slot, list: decodedList(value, kind, decode, onUndecodable) };
}

/** The rows of the decoded campaigns, each judged at `chain`, by campaign id. */
export function rowsOf(campaigns: readonly { pubkey: Address; value: Campaign }[], chain: ChainTime): Row[] {
  const rows: Row[] = campaigns.map(({ pubkey, value }) => ({
    address: pubkey,
    campaign: value,
    view: publicState(value, chain),
  }));
  rows.sort((a, b) => (a.campaign.id < b.campaign.id ? -1 : a.campaign.id > b.campaign.id ? 1 : 0));
  return rows;
}

/** The decoded `PrizeSponsor` accounts, by their campaign's address. */
export function sponsorsOf(list: readonly { value: PrizeSponsor }[]): Map<string, PrizeSponsor[]> {
  const sponsors = new Map<string, PrizeSponsor[]>();
  for (const { value } of list)
    (sponsors.get(value.campaign) ?? sponsors.set(value.campaign, []).get(value.campaign)!).push(value);
  return sponsors;
}

/**
 * What the snapshot takes from the config: whether entries are halted, kind 19's switch bit and the team keys; null
 * when unread (kind 19 off then).
 */
export const configFields = (config: GlobalConfig | null) => ({
  entriesHalted: config ? config.operatingLevel !== OperatingLevel.Normal : null,
  kind19On: config ? Math.floor(config.switches.kindsEnabled / 2 ** 19) % 2 === 1 : false,
  team: config ? teamOf(config) : null,
});

/** Everything read again, each listing and account: the reference snapshot-carry.ts's output is tested against. */
export async function takeSnapshot(rpc: SolanaRpc, onUndecodable?: OnUndecodable): Promise<Snapshot> {
  const chain = await readChainTime(rpc);
  const rows = rowsOf(await listed(rpc, "campaign", decodeCampaign, onUndecodable), chain);
  const sponsors = sponsorsOf(await listed(rpc, "prizeSponsor", decodePrizeSponsor, onUndecodable));
  const [config, deploySlot] = await Promise.all([readConfig(rpc), readDeploySlot(rpc)]);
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

/**
 * Purpose: one read of the chain: every campaign account of the program, listed by its size and tag byte (Sprint 23:
 *          the v2 config is 1,024 bytes too) and decoded by the SDK (a wrong owner, tag or version is skipped), with
 *          its public state computed from the chain's own clock; since Sprint 31 every `PrizeSponsor` account the same
 *          way, by campaign, for the sponsors of the campaign's JSON; since Sprint 08's third part, whether the program
 *          halted entries (`GlobalConfig.operating_level`) and the slot of its last deploy (ProgramData), each read on
 *          its own: a failure leaves it unknown (null) and never fails the snapshot. Keeps no state; the store holds the
 *          last snapshot. The team label is the indexer's (team-labels.ts); the config's current team is read only for
 *          its fallback while the indexer has no label for an opening (the fix round).
 * Version: 0.3.0 (Sprint 31: the prize sponsors; the config's team only as the label's fallback; 0.2.2, Sprint 23's
 *          review: the config's team; 0.2.1, the tag byte in the filter; 0.2.0, the operating level and the deploy slot)
 * Sprint:  08 (indexer and API, hackathon MVP; the third part); 23; 31 (the API DTOs)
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

/** The program's accounts of one kind, each decoded by the SDK's loader; one it refuses is skipped. */
async function listed<T>(rpc: SolanaRpc, kind: "campaign" | "prizeSponsor", decode: (a: never) => T) {
  const accounts = await rpc
    .getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters: [...accountFilters(kind)] })
    .send();
  const out: { pubkey: Address; value: T }[] = [];
  for (const { pubkey, account } of accounts) {
    const data = new Uint8Array(getBase64Encoder().encode(account.data[0]));
    try {
      out.push({ pubkey, value: decode({ owner: account.owner, data } as never) });
    } catch {
      continue; // not an account of this program (wrong owner, tag or version): skipped, never read further
    }
  }
  return out;
}

export async function takeSnapshot(rpc: SolanaRpc): Promise<Snapshot> {
  const chain = await readChainTime(rpc);
  const rows: Row[] = (await listed(rpc, "campaign", decodeCampaign)).map(({ pubkey, value }) => ({
    address: pubkey,
    campaign: value,
    view: publicState(value, chain),
  }));
  rows.sort((a, b) => (a.campaign.id < b.campaign.id ? -1 : a.campaign.id > b.campaign.id ? 1 : 0));
  const sponsors = new Map<string, PrizeSponsor[]>();
  for (const { value } of await listed(rpc, "prizeSponsor", decodePrizeSponsor))
    (sponsors.get(value.campaign) ?? sponsors.set(value.campaign, []).get(value.campaign)!).push(value);
  const [config, deploySlot] = await Promise.all([readConfig(rpc), readDeploySlot(rpc)]);
  const entriesHalted = config ? config.operatingLevel !== OperatingLevel.Normal : null;
  const team = config ? teamOf(config) : null;
  return {
    takenAt: new Date().toISOString(),
    asOfSlot: chain.slot,
    chain,
    rows,
    sponsors,
    entriesHalted,
    team,
    deploySlot,
  };
}

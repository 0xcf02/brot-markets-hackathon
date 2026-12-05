/**
 * Purpose: what the creation box reads through the site's RPC (the public devnet one until Sprint 08's `/rpc` relay
 *          exists; TP §7.2): the program's config, the chain's clock and epoch schedule, Pyth's sponsored SOL/USD account
 *          (the one the program charges at), each listed feed's sponsored account (row 4), the rents of the two new
 *          accounts, and, for a draft, the account in its slot (with, for a graduation campaign, the config its pool
 *          names; for a pool-average one, the four accounts its pool names and its token's metadata) and whether the
 *          campaign's address and its vault are still free (row 10). Reads only; the SDK's preparation reads all of it
 *          again before signing (A-3).
 * Version: 0.3.0 (Sprint 43: a pool's four accounts; 0.2.0, the sixth kind: a curve's config)
 * Sprint:  19 (site: open a campaign); the sixth kind's site; 43
 */
import type { Address } from "@solana/kit";
import {
  ACCOUNT_LEN,
  ACCOUNT_LEN_V5,
  bytesToHex,
  campaignAddress,
  configAddress,
  curveConfigOf,
  decodeGlobalConfig,
  feedLabel,
  feedsOf,
  fetchRaw,
  fetchRawMany,
  readChainTime,
  readPriceUpdate,
  readEpochSchedule,
  poolOpeningAccounts,
  rentExemptMinimum,
  SYSTEM_PROGRAM_ID,
  tokenMetadataAddress,
  SOL_USD_ACCOUNT,
  TOKEN_ACCOUNT_LEN,
  sponsoredPriceAddress,
  vaultAddress,
  type AccountShape,
  type ChainTime,
  type EpochSchedule,
  type FeedCluster,
  type FetchedAccount,
  type GlobalConfig,
  type SolanaRpc,
} from "@brot/sdk/read";

import { SITE_CLUSTER } from "@/lib/config";

import { publishConfig } from "./config-feed";
import type { OpenKindName } from "./kind-name";
import type { PoolAccountsRead } from "./pool-check";

/**
 * The build the site talks to, from `NEXT_PUBLIC_CLUSTER` through the SDK's one mapper (@/lib/config's `SITE_CLUSTER`:
 * "mainnet" or "mainnet-beta" is mainnet, "devnet" or a missing name devnet, any other name stops the build): its
 * feed list (programs/brot-markets/src/feeds.rs) and its kinds (the SDK's per-cluster list).
 */
export const FEED_CLUSTER: FeedCluster = SITE_CLUSTER;

export type FeedRead = { hex: string; symbol: string; address: Address; account: FetchedAccount | null };

export type BoxWorld = {
  config: GlobalConfig | null;
  clock: ChainTime;
  epochSchedule: EpochSchedule;
  solUsd: FetchedAccount | null;
  feeds: FeedRead[];
  /** `tokenVault` (Sprint 37b): a USDC campaign's token account, one more rent the creator pays. */
  rents: { campaign: bigint; vault: bigint; question: bigint; tokenVault?: bigint };
};

let feedAddresses: Promise<{ hex: string; symbol: string; address: Address }[]> | null = null;

/** The listed feeds' sponsored accounts, derived once per page (PDAs of the Pyth push oracle). */
function listedFeeds() {
  feedAddresses ??= Promise.all(
    feedsOf(FEED_CLUSTER).map(async ([hex, symbol]) => ({
      hex,
      symbol: feedLabel(symbol),
      address: await sponsoredPriceAddress(hex),
    })),
  );
  return feedAddresses;
}

let rents: Promise<BoxWorld["rents"]> | null = null;

/** Everything the box reads once per refresh, in three calls and a cached fourth. */
export async function readWorld(rpc: SolanaRpc): Promise<BoxWorld> {
  const feeds = await listedFeeds();
  const [configAt, clock, epochSchedule] = await Promise.all([
    configAddress(),
    readChainTime(rpc),
    readEpochSchedule(rpc),
  ]);
  rents ??= Promise.all([
    rentExemptMinimum(rpc, ACCOUNT_LEN.campaign),
    rentExemptMinimum(rpc, ACCOUNT_LEN.vault),
    rentExemptMinimum(rpc, ACCOUNT_LEN_V5.questionMarker),
    rentExemptMinimum(rpc, TOKEN_ACCOUNT_LEN),
  ])
    .then(([campaign, vault, question, tokenVault]) => ({ campaign, vault, question, tokenVault }))
    .catch((error) => {
      rents = null; // asked again on the next refresh, never remembered as failed
      throw error;
    });
  const [accounts, rent] = await Promise.all([
    fetchRawMany(rpc, [configAt, SOL_USD_ACCOUNT, ...feeds.map((f) => f.address)]),
    rents,
  ]);
  const [config, solUsd, ...feedAccounts] = accounts;
  const decoded = config ? decodeGlobalConfig(config) : null;
  publishConfig(decoded); // Sprint 48: kind 19's box reads the config from here (config-feed.ts)
  return {
    config: decoded,
    clock,
    epochSchedule,
    solUsd,
    feeds: feeds.map((f, i) => ({ ...f, account: feedAccounts[i] })),
    rents: rent,
  };
}

const shape = (account: FetchedAccount | null): AccountShape =>
  account ? { owner: account.owner, dataLength: account.data.length } : null;

/** A graduation campaign's curve config: the address its pool names, and the account there (`null`: none). */
export type CurveConfigRead = { address: Address; account: FetchedAccount | null };

/**
 * The account in the draft's slot, and the campaign's address and vault for `id` as they stand (row 10). For `kind`
 * "curve", also the config the pool names, which the opening passes after the nine slots (`null`: no pool to name one).
 */
export async function readDraftAccounts(rpc: SolanaRpc, id: bigint, metric: Address | null, kind?: OpenKindName) {
  const campaign = await campaignAddress(id);
  const vault = await vaultAddress(campaign);
  const [campaignAccount, vaultAccount, metricAccount] = await fetchRawMany(rpc, [
    campaign,
    vault,
    ...(metric ? [metric] : []),
  ]);
  const read = metric ? (metricAccount ?? null) : null;
  const configAt = kind === "curve" ? curveConfigOf(read) : null;
  const curveConfig: CurveConfigRead | null = configAt
    ? { address: configAt, account: await fetchRaw(rpc, configAt) }
    : null;
  const pool = kind === "average" && read ? await readPoolAccounts(rpc, read) : null;
  return { campaign: shape(campaignAccount), vault: shape(vaultAccount), metric: read, curveConfig, pool };
}

/**
 * Sprint 43: a pool-average campaign's pool names four more accounts the opening passes (its record, its token's mint,
 * its two vaults), read here with the mint's metadata for its ticker; the config says which USDC quotes a pool. An
 * address with no account reads as the System Program's, empty, as the program reads it. `null`: not a pool the kind
 * reads, so it names none.
 */
async function readPoolAccounts(rpc: SolanaRpc, pool: FetchedAccount): Promise<PoolAccountsRead | null> {
  const config = await fetchRaw(rpc, await configAddress());
  const usdc = config ? decodeGlobalConfig(config).usdcMint : SYSTEM_PROGRAM_ID;
  const usdcMint = usdc === SYSTEM_PROGRAM_ID ? null : usdc;
  const named = poolOpeningAccounts(pool.owner, pool.data, usdcMint);
  if (!named) return null;
  const metadataAt = await tokenMetadataAddress(named[1]);
  const read = await fetchRawMany(rpc, [...named, metadataAt]);
  const accounts = named.map((address, i) => read[i] ?? { address, owner: SYSTEM_PROGRAM_ID, data: new Uint8Array() });
  return { accounts, metadata: read[4] ?? null, usdcMint };
}
export type DraftAccounts = Awaited<ReturnType<typeof readDraftAccounts>>;

/** The campaign's own account at `id`, for the retry guard (`null`: it does not exist). */
export const readCampaignAt = async (rpc: SolanaRpc, id: bigint) => fetchRaw(rpc, await campaignAddress(id));

/** A feed's hex id as the program stores it, for a match against a stored campaign. */
export const feedHexOf = (feedId: Uint8Array) => bytesToHex(feedId);

/** The feed's exponent from its sponsored account as read; `null` when it cannot be read (moved from check.ts). */
export const exponentOf = (world: BoxWorld, feedHex: string | null): number | null => {
  const feed = world.feeds.find((f) => f.hex === feedHex);
  if (!feed?.account) return null;
  try {
    return readPriceUpdate(feed.account.owner, feed.account.data, feed.hex).exponent;
  } catch {
    return null;
  }
};

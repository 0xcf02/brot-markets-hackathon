/**
 * Purpose: what one keeper cycle reads, in as few calls as the chain allows (TP §3.5, "100 per getMultipleAccounts";
 *          RPC audit 2026-11-18, the Helius Free plan): one head batch (`getMultipleAccounts`) of the config, the Clock
 *          sysvar (the chain's clock, never this machine's, A-7), the fee vault, Pyth's SOL/USD sponsored account, the
 *          keeper's wallet (both balances come with the accounts) and what the directory hints (directory.ts): the keys
 *          that can open a house campaign, the campaigns it knows and every address the last cycle read beside them
 *          (their vaults, the open ones' metric accounts, a step's own reads through `readAgain`). The directory
 *          compares the config's bytes and those keys' lamports with the last cycle's to tell whether to list again,
 *          so no rule costs a call of its own. The campaigns come from that batch, or from a listing
 *          when the directory says one is due (the first cycle's before the head batch, so it reads them all); a second
 *          batch reads only what the head missed (a campaign new to the directory). Each address is read once, however
 *          many campaigns share it ("price per feed, not per campaign"). The rent minimums are asked once per process.
 *          Since Sprint 46, `chainReadAt`: this machine's time at the head batch's middle, for the Clock duties' timers;
 *          since Sprint 50 the view may carry the pots (`pots`, read by cycle.ts through pot-chain.ts).
 * Version: 0.2.1 (merge of `main`: `chainReadAt`, `pots`; 0.2.0, RPC audit: head batch, directory, `readAgain`)
 * Sprint:  07 carry-over (Sprint 06 DoD: batched reads); RPC audit, 2026-11-18; 46; 50
 */
import { address, getBase64Encoder, type Address } from "@solana/kit";
import {
  CLOCK_SYSVAR_ID,
  SOL_USD_ACCOUNT,
  Status,
  chainTimeOf,
  configAddress,
  decodeGlobalConfig,
  feeVaultAddress,
  rentOnce,
  vaultAddress,
  type ChainTime,
  type FetchedAccount,
  type GlobalConfig,
  type SolanaRpc,
} from "@brot/sdk/read";

import type { OpenCampaign } from "./campaigns";
import { createDirectory, type Directory } from "./directory";
import type { PotAt } from "./pot-chain";
import { sendCount } from "./send";
import { readAtSlot } from "./wake-slot";

/** An account as `getMultipleAccounts` returns it: the owner, the bytes and the lamports. */
export type Held = FetchedAccount & { lamports: bigint };

export type ChainView = {
  chain: ChainTime;
  /** Sprint 46: this machine's clock (ms) when the Clock sysvar was read, so a duty's timer counts from that read. */
  chainReadAt?: number;
  campaigns: OpenCampaign[];
  config: GlobalConfig | null;
  feeVault: Held | null;
  solUsd: Held | null;
  /** Each open campaign's metric account, by address; `null` when it does not exist. */
  metrics: Map<string, Held | null>;
  /** Each campaign's vault lamports, by campaign address. */
  vaults: Map<string, bigint>;
  keeperLamports: bigint;
  /** Sprint 50: the pots this cycle works on, with their Cakes (pot-chain.ts); absent when none is read. */
  pots?: PotAt[];
  /** `getMultipleAccounts` calls this view took, for /healthz and the load test. */
  batches: number;
  /** Sprint 37: the rent minimums the escrows' alert reads (a data-less account, a token account), read from the RPC
   *  only once the config has a USDC mint; absent otherwise. */
  rents?: { feeVault: bigint; token: bigint };
  /** RPC audit: every account this view's batches read, by address, for a later step (`readAgain`). */
  accounts?: ReadonlyMap<string, Held | null>;
  /** RPC audit: the campaigns were listed this cycle (`getProgramAccounts`), not read from the head batch. */
  listed?: boolean;
  /** RPC audit: send.ts's count when the view was read; a transaction sent since may have moved what it read. */
  sentAtRead?: number;
  /** RPC audit: addresses for the next cycle's head batch (the directory's). */
  want?: (addresses: readonly string[]) => void;
  /** Round 3's review: the head batch's context slot, and whether it was read below the slot asked (wake-slot.ts). */
  contextSlot?: bigint | null;
  behind?: boolean;
};

const NO_MINT = "11111111111111111111111111111111";

/** The largest `getMultipleAccounts` the RPC accepts. */
export const BATCH = 100;

const vaultCache = new Map<string, Address>();
async function vaultOf(campaign: Address): Promise<Address> {
  const known = vaultCache.get(campaign);
  if (known) return known;
  const vault = await vaultAddress(campaign);
  vaultCache.set(campaign, vault);
  return vault;
}

/** `addresses` (duplicates read once), 100 per call, at `minContextSlot` or later when given (wake-slot.ts). */
export async function fetchMany(
  rpc: SolanaRpc,
  addresses: readonly string[],
  minContextSlot?: bigint,
): Promise<{ accounts: Map<string, Held | null>; calls: number; slot: bigint | null }> {
  const unique = [...new Set(addresses)];
  const accounts = new Map<string, Held | null>();
  let calls = 0;
  let slot: bigint | null = null;
  const bound = minContextSlot === undefined ? {} : { minContextSlot };
  for (let from = 0; from < unique.length; from += BATCH) {
    const chunk = unique.slice(from, from + BATCH);
    const { context, value } = await rpc
      .getMultipleAccounts(
        chunk.map((at) => address(at)),
        { encoding: "base64", commitment: "confirmed", ...bound },
      )
      .send();
    calls++;
    if (context?.slot !== undefined && (slot === null || BigInt(context.slot) > slot)) slot = BigInt(context.slot);
    chunk.forEach((at, i) => {
      const account = value[i];
      accounts.set(
        at,
        account
          ? {
              address: at,
              owner: account.owner,
              data: new Uint8Array(getBase64Encoder().encode(account.data[0])),
              lamports: BigInt(account.lamports),
            }
          : null,
      );
    });
  }
  return { accounts, calls, slot };
}

/**
 * `addresses` as this cycle's batches read them, when they hold every one and this process sent nothing since the
 * view was read; read now otherwise (`fetchMany`). Either way they join the next cycle's head batch.
 */
export async function readAgain(
  rpc: SolanaRpc,
  view: Pick<ChainView, "accounts" | "sentAtRead" | "want"> | null | undefined,
  addresses: readonly string[],
): Promise<{ accounts: ReadonlyMap<string, Held | null>; calls: number }> {
  view?.want?.(addresses);
  const read = view?.accounts;
  const still = read !== undefined && view?.sentAtRead === sendCount();
  if (still && addresses.every((at) => read.has(at))) return { accounts: read, calls: 0 };
  return fetchMany(rpc, addresses);
}

function configOf(held: Held | null): GlobalConfig | null {
  try {
    return held ? decodeGlobalConfig(held) : null;
  } catch {
    return null; // not the program's config: nothing that reads it is trusted this cycle
  }
}

/** What the cycle reads for `campaigns`: each open one's metric account and every one's vault. */
async function readsOf(campaigns: readonly OpenCampaign[]) {
  const metricOf = campaigns.filter((c) => c.campaign.status === Status.Open).map((c) => c.campaign.metricAccount);
  return { metricOf, vaults: await Promise.all(campaigns.map((c) => vaultOf(c.address))) };
}

/** One cycle's view of the chain (no directory kept between cycles: a listing); its head batch at `minContextSlot`. */
export async function readChainView(
  rpc: SolanaRpc,
  keeper: Address,
  directory: Directory = createDirectory(),
  minContextSlot?: bigint | null,
): Promise<ChainView> {
  const [config, feeVault] = [await configAddress(), await feeVaultAddress()];
  const start = await directory.startCycle(rpc);
  const first = start.first ? await readsOf(start.first) : { metricOf: [], vaults: [] };
  const fixed = [config, CLOCK_SYSVAR_ID, feeVault, SOL_USD_ACCOUNT, keeper];
  const reads = [...fixed, ...start.hints, ...first.metricOf, ...first.vaults];
  const asked = Date.now();
  const { value: head, behind } = await readAtSlot((min) => fetchMany(rpc, reads, min), minContextSlot);
  const chainReadAt = Math.round((asked + Date.now()) / 2); // Sprint 46: the Clock duties' timers count from here
  const clock = head.accounts.get(CLOCK_SYSVAR_ID);
  if (!clock) throw new Error("the Clock sysvar is missing");
  const configRaw = head.accounts.get(config) ?? null;
  const decoded = configOf(configRaw);
  const { campaigns, listed } = await directory.campaigns(rpc, { raw: configRaw, decoded }, head.accounts);
  const { metricOf, vaults } = await readsOf(campaigns);
  const wanted = [...metricOf, ...vaults];
  const rest = await fetchMany(
    rpc,
    wanted.filter((at) => !head.accounts.has(at)),
  );
  const accounts = new Map([...head.accounts, ...rest.accounts]);
  directory.want(wanted);
  const usdc = decoded !== null && decoded.usdcMint !== NO_MINT;
  const rents = usdc ? { feeVault: await rentOnce(rpc, 0), token: await rentOnce(rpc, 165) } : null;
  return {
    ...(rents ? { rents } : {}),
    chain: chainTimeOf(clock.data),
    chainReadAt,
    campaigns,
    config: decoded,
    feeVault: accounts.get(feeVault) ?? null,
    solUsd: accounts.get(SOL_USD_ACCOUNT) ?? null,
    metrics: new Map(metricOf.map((at) => [at, accounts.get(at) ?? null])),
    vaults: new Map(campaigns.map((c, i) => [c.address, accounts.get(vaults[i]!)?.lamports ?? 0n])),
    keeperLamports: accounts.get(keeper)?.lamports ?? 0n,
    batches: head.calls + rest.calls,
    accounts,
    listed,
    sentAtRead: sendCount(),
    want: (addresses) => directory.want(addresses),
    contextSlot: head.slot,
    behind,
  };
}

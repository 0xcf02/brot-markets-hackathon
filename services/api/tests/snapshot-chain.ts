/**
 * Purpose: a fake chain for the read API's snapshot tests (the RPC credit cut of 2026-11-18), no cluster: the Clock
 *          sysvar, the config, campaigns, prize sponsors, wallets and ProgramData as owner, lamports and bytes, served
 *          through Kit-shaped `getAccountInfo`, `getMultipleAccounts` (at most 100 keys, as the RPC) and
 *          `getProgramAccounts` (the dataSize and tag-byte filters, `withContext`), each call recorded by method (a
 *          listing by its kind). `rpc()` gives a view with its own record, so the whole read (`takeSnapshot`) and the
 *          carried one (snapshot-carry.ts) can read the same chain and be counted apart. `listingLag` makes listings
 *          answer from an older slot, as a node behind its load balancer.
 * Version: 0.1.0
 * Sprint:  RPC credit cut, 2026-11-18
 */
import { getAddressDecoder, getBase58Encoder, getBase64Decoder, type Address } from "@solana/kit";
import {
  ACCOUNT_LEN,
  ACCOUNT_TAG,
  BPF_LOADER_UPGRADEABLE_ID,
  CLOCK_SYSVAR_ID,
  configAddress,
  getGlobalConfigDecoder,
  LAYOUT_VERSION,
  programDataAddress,
  PROGRAM_ID,
  type Campaign,
  type GlobalConfig,
  type PrizeSponsor,
  type SolanaRpc,
} from "@brot/sdk/read";

import * as A from "../../../packages/sdk/src/idl/generated/accounts";
import { ZERO_CAMPAIGN } from "./campaign-kit";

/** A distinct address per number. */
export const KEY = (n: number): Address =>
  getAddressDecoder().decode(Uint8Array.from({ length: 32 }, (_, i) => [7, n >> 8, n & 255][i] ?? 9));
const SYSVAR_OWNER = "Sysvar1111111111111111111111111111111111111";
const SYSTEM = "11111111111111111111111111111111";

type Stored = { owner: string; lamports: bigint; data: Uint8Array };
type Filter = { dataSize?: bigint; memcmp?: { offset: bigint; bytes: string } };

export const campaignBytes = (over: Partial<Campaign>) =>
  new Uint8Array(
    A.getCampaignEncoder().encode({
      ...ZERO_CAMPAIGN,
      ...{ tag: ACCOUNT_TAG.campaign, version: LAYOUT_VERSION.campaign },
      ...over,
    }),
  );

const ZERO_CONFIG: GlobalConfig = getGlobalConfigDecoder().decode(new Uint8Array(ACCOUNT_LEN.globalConfig));
export const configBytes = (over: Partial<GlobalConfig>) =>
  new Uint8Array(
    A.getGlobalConfigEncoder().encode({
      ...ZERO_CONFIG,
      ...{ tag: ACCOUNT_TAG.globalConfig, version: LAYOUT_VERSION.globalConfig },
      ...over,
    }),
  );

const ZERO_SPONSOR: PrizeSponsor = A.getPrizeSponsorDecoder().decode(new Uint8Array(ACCOUNT_LEN.prizeSponsor));
export const sponsorBytes = (over: Partial<PrizeSponsor>) =>
  new Uint8Array(
    A.getPrizeSponsorEncoder().encode({
      ...ZERO_SPONSOR,
      ...{ tag: ACCOUNT_TAG.prizeSponsor, version: LAYOUT_VERSION.prizeSponsor },
      ...over,
    }),
  );

export async function fakeChain() {
  const accounts = new Map<string, Stored>();
  const state = { slot: 1_000n, unixTimestamp: 1_800_000_000n, listingLag: 0n };
  const [config, programData] = [String(await configAddress()), String(await programDataAddress())];

  const clock = () => {
    const data = new Uint8Array(40);
    new DataView(data.buffer).setBigUint64(0, state.slot, true);
    new DataView(data.buffer).setBigInt64(32, state.unixTimestamp, true);
    return { owner: SYSVAR_OWNER, lamports: 1n, data };
  };
  const read = (at: string): Stored | null => (at === CLOCK_SYSVAR_ID ? clock() : (accounts.get(at) ?? null));
  const shaped = (a: Stored | null) =>
    a && {
      owner: a.owner,
      lamports: a.lamports,
      executable: false,
      data: [getBase64Decoder().decode(a.data), "base64"],
    };
  const matches = (a: Stored, filters: Filter[]) =>
    a.owner === PROGRAM_ID &&
    filters.every((f) =>
      f.dataSize !== undefined
        ? BigInt(a.data.length) === f.dataSize
        : a.data[Number(f.memcmp!.offset)] === getBase58Encoder().encode(f.memcmp!.bytes)[0],
    );
  const kindOf = (filters: Filter[]) =>
    filters.some((f) => f.dataSize === BigInt(ACCOUNT_LEN.prizeSponsor)) ? "prizeSponsor" : "campaign";

  /** A view of the chain with its own record of calls. */
  function rpc() {
    const calls: string[] = [];
    const view = {
      getAccountInfo: (at: string) => ({
        send: async () => (calls.push("getAccountInfo"), { context: { slot: state.slot }, value: shaped(read(at)) }),
      }),
      getMultipleAccounts: (keys: string[]) => ({
        send: async () => {
          calls.push("getMultipleAccounts");
          if (keys.length > 100) throw new Error("more than 100 keys");
          return { context: { slot: state.slot }, value: keys.map((k) => shaped(read(k))) };
        },
      }),
      getProgramAccounts: (_: string, o: { filters: Filter[]; withContext?: boolean }) => ({
        send: async () => {
          calls.push(`getProgramAccounts:${kindOf(o.filters)}`);
          const value = [...accounts]
            .filter(([, a]) => matches(a, o.filters))
            .map(([pubkey, a]) => ({ pubkey, account: shaped(a) }));
          return o.withContext ? { context: { slot: state.slot - state.listingLag }, value } : value;
        },
      }),
    };
    return { rpc: view as unknown as SolanaRpc, calls };
  }

  const put = (at: string, owner: string, data: Uint8Array, lamports = 1_000_000n) =>
    void accounts.set(at, { owner, lamports, data });
  const deploy = (slot: bigint) => {
    const data = new Uint8Array(45);
    new DataView(data.buffer).setUint32(0, 3, true);
    new DataView(data.buffer).setBigUint64(4, slot, true);
    put(programData, BPF_LOADER_UPGRADEABLE_ID, data);
  };
  return {
    state,
    rpc,
    deploy,
    setConfig: (over: Partial<GlobalConfig>) => put(config, PROGRAM_ID, configBytes(over)),
    setCampaign: (at: Address, over: Partial<Campaign>) => put(at, PROGRAM_ID, campaignBytes(over)),
    setSponsor: (at: Address, over: Partial<PrizeSponsor>) => put(at, PROGRAM_ID, sponsorBytes(over)),
    setWallet: (at: Address, lamports: bigint) => put(at, SYSTEM, new Uint8Array(0), lamports),
    remove: (at: Address) => void accounts.delete(at),
  };
}

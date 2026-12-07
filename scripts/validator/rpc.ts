/**
 * Purpose: talk to a cluster over JSON-RPC for the ops scripts: the cluster guard (a non-local URL is refused
 *          unless the caller names the cluster on purpose; the genesis hash is printed before anything is
 *          sent), account bytes, the Clock, rent and the local airdrop. Sending a transaction is ./send.ts,
 *          re-exported here so every caller keeps its import.
 * Version: 0.3.1 (Sprint 58 fix round: the airdrop's limit is 60 s; 0.3.0, Sprint 58: `airdrop` throws when the balance does not rise; 0.2.0, Sprint 56: the send moved to ./send.ts; 0.1.4, Sprint 16, the review's F1: a JSON-RPC error keeps its code)
 * Sprint:  05 (SDK and the devnet cycle), lane OPS; 16; 56; 58
 */
export { expectOk, expectRefusal, send, type Sent } from "./send";

export type Rpc = { url: string; call: <T = any>(method: string, params?: unknown[]) => Promise<T> };

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** True when `url` points at this machine (a local validator or surfnet). */
export function isLocalUrl(url: string): boolean {
  return LOCAL_HOSTS.has(new URL(url).hostname);
}

/**
 * A JSON-RPC client for `url`. A URL that is not local is refused unless `allowRemote` names why (the
 * cluster flag the operator typed), so no script reaches devnet or mainnet by default.
 */
export function connect(url: string, allowRemote: string | null = null): Rpc {
  if (!isLocalUrl(url) && !allowRemote) throw new Error(`refusing non-local RPC ${new URL(url).host}: pass --cluster`);
  let id = 0;
  const call = async <T>(method: string, params: unknown[] = []): Promise<T> => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      signal: AbortSignal.timeout(120_000), // a surfnet that stops answering fails the run, it does not hang it
    });
    const body = (await response.json()) as { result?: T; error?: { code: number; message: string } };
    if (body.error)
      throw Object.assign(new Error(`${method}: ${body.error.message} (${body.error.code})`), {
        code: body.error.code,
      });
    return body.result as T;
  };
  return { url, call };
}

/** The cluster's genesis hash and version, printed so the operator sees which cluster a run will write to. */
export async function describeCluster(rpc: Rpc): Promise<{ genesisHash: string; version: string }> {
  const genesisHash = await rpc.call<string>("getGenesisHash");
  const version = await rpc.call<Record<string, unknown>>("getVersion");
  const shown = String(version["solana-core"] ?? version["surfnet-version"] ?? "unknown");
  // Only the origin: a path or a query can carry a provider's API key (Sprint 05 deploy review, F9).
  console.log(`cluster: ${new URL(rpc.url).origin}  genesis ${genesisHash}  version ${shown}`);
  return { genesisHash, version: shown };
}

export type Account = { address: string; owner: string; lamports: bigint; executable: boolean; data: Uint8Array };

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** An account's bytes, or null when it does not exist. */
export async function account(rpc: Rpc, address: string): Promise<Account | null> {
  const info = await rpc.call<any>("getAccountInfo", [address, { encoding: "base64", commitment: "confirmed" }]);
  const value = info.value;
  if (!value) return null;
  const data = Uint8Array.from(atob(value.data[0]), (c) => c.charCodeAt(0));
  return { address, owner: value.owner, lamports: BigInt(value.lamports), executable: value.executable, data };
}

export const balance = async (rpc: Rpc, address: string): Promise<bigint> =>
  (await account(rpc, address))?.lamports ?? 0n;

export type Clock = { slot: bigint; epoch: bigint; unixTimestamp: bigint };

/** The cluster's Clock sysvar: the time the program reads, never the machine's clock (A-7). */
export async function clock(rpc: Rpc): Promise<Clock> {
  const sysvar = "SysvarC1ock11111111111111111111111111111111";
  const info = await rpc.call<any>("getAccountInfo", [sysvar, { encoding: "jsonParsed", commitment: "confirmed" }]);
  const parsed = info.value.data.parsed.info;
  return { slot: BigInt(parsed.slot), epoch: BigInt(parsed.epoch), unixTimestamp: BigInt(parsed.unixTimestamp) };
}

/** `getMinimumBalanceForRentExemption`: rent is read from the cluster, never a constant (Sprint 04, decision 6). */
export const rentFor = async (rpc: Rpc, size: number): Promise<bigint> =>
  BigInt(await rpc.call<number>("getMinimumBalanceForRentExemption", [size]));

/** 60 s: the old wait was 80 polls that stretched when the RPC slowed down; a wall-clock 20 s was shorter on a loaded runner (Sprint 58 fix round). */
export const AIRDROP_TIMEOUT_MS = 60_000;

/**
 * Airdrops on a local cluster and waits for the balance to rise by `lamports`. A balance that has not risen after `timeoutMs` (60 s) is
 * an ERROR naming the wallet, the amount and the balance seen: a wallet that is not funded fails the run at once, it never goes on
 * to fail later with a confusing "insufficient funds" (Sprint 58, Sprint 56's F9; before, the wait ended silently).
 */
export async function airdrop(
  rpc: Rpc,
  address: string,
  lamports: bigint,
  timeoutMs = AIRDROP_TIMEOUT_MS,
): Promise<void> {
  const before = await balance(rpc, address);
  await rpc.call("requestAirdrop", [address, Number(lamports)]);
  const deadline = Date.now() + timeoutMs;
  let seen = await balance(rpc, address);
  while (seen < before + lamports) {
    if (Date.now() >= deadline)
      throw new Error(
        `airdrop of ${lamports} lamports to ${address} not confirmed after ${timeoutMs / 1000} s (balance ${seen}, wanted ${before + lamports})`,
      );
    await sleep(250);
    seen = await balance(rpc, address);
  }
}

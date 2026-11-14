// Purpose: read-only mainnet JSON-RPC for the IDL census: retries on the public endpoint's 429s, accounts read in
//          batches (with a byte slice, so a program's binary is never downloaded), and a genesis check so a URL that
//          answers for another cluster fails before anything is read.
// Version: 0.0.1
// Sprint:  none (research, 2026-11-14: the founder's IDL census)

export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const ENDPOINT = process.env.MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
/** What the report says about the endpoint: never the URL, which may carry a key. */
export const RPC_LABEL = process.env.MAINNET_RPC_URL
  ? "a keyed mainnet RPC (MAINNET_RPC_URL)"
  : "the public mainnet RPC";

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Public endpoints answer 429 under load: wait and retry, from 2 s up to a minute, instead of failing the run. */
export async function retry<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      const transient = /429|Too many|50[0234]|timed? ?out|ECONNRESET|fetch failed|socket|aborted/i;
      if (attempt >= 7 || !transient.test(String(error))) throw error;
      await sleep(Math.min(60_000, 2_000 * 2 ** attempt));
    }
  }
}

export async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  return retry(async () => {
    const init = { method: "POST", headers: { "content-type": "application/json" }, body };
    const response = await fetch(ENDPOINT, { ...init, signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`${response.status} ${method}`);
    const json = (await response.json()) as { result?: T; error?: { code: number; message: string } };
    if (json.error) throw new Error(`${method} ${json.error.code}: ${json.error.message}`);
    return json.result as T;
  });
}

export type Account = { owner: string; executable: boolean; data: Buffer };
type Raw = { owner: string; executable: boolean; data: [string, string] } | null;
export type Slice = { offset: number; length: number };

/** getMultipleAccounts in batches; a missing account maps to null. `slice` limits the bytes each account returns. */
export async function getAccounts(addresses: string[], batch = 100, slice?: Slice) {
  const out = new Map<string, Account | null>();
  const config = slice ? { encoding: "base64", dataSlice: slice } : { encoding: "base64" };
  for (let i = 0; i < addresses.length; i += batch) {
    const part = addresses.slice(i, i + batch);
    const result = await rpc<{ value: Raw[] }>("getMultipleAccounts", [part, config]);
    result.value.forEach((raw, j) => {
      const data = raw ? Buffer.from(raw.data[0], "base64") : null;
      out.set(part[j]!, raw && data ? { owner: raw.owner, executable: raw.executable, data } : null);
    });
  }
  return out;
}

/** Refuses an endpoint of another cluster, and returns the finalized slot the census is dated by. */
export async function assertMainnet(): Promise<number> {
  const genesis = await rpc<string>("getGenesisHash", []);
  if (genesis !== MAINNET_GENESIS) throw new Error(`the RPC answers for another cluster (${genesis})`);
  return rpc<number>("getSlot", [{ commitment: "finalized" }]);
}

/** A public JSON document (OtterSec, Jupiter, the Explorer's list), with retries and a size cap. */
export async function getJson<T>(url: string, maxBytes = 20_000_000): Promise<T> {
  return retry(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`${response.status} at ${new URL(url).host}`);
    const text = await response.text();
    if (text.length > maxBytes) throw new Error(`${new URL(url).host} answered over ${maxBytes} bytes`);
    return JSON.parse(text) as T;
  });
}

/**
 * Purpose: measure the skew between devnet's cluster clock and Pyth's publish times, against `CLOCK_MARGIN` (60 s)
 *          (QUESTION-FORMATS-SPEC section 19, an acceptance criterion before any race opens). Read-only, on the PUBLIC
 *          devnet RPC alone (never the keyed URL, no Hermes key), at most one request a second. Once a minute it reads,
 *          in ONE getMultipleAccounts (so one slot): the sponsored price accounts of SOL, BTC and ETH and the Clock
 *          sysvar; then `getBlockTime` of each distinct posted slot and of the Clock's slot. One JSON line a cycle.
 * Usage:   bun services/keeper/scripts/clock-skew-sampler.ts <out.jsonl> [hours=5] [intervalSeconds=60]
 * Version: 0.1.0
 * Sprint:  51 (lane qs)
 */
import { appendFileSync } from "node:fs";
import { getBase64Encoder, type Address } from "@solana/kit";
import { SOL_USD_FEED_HEX, sponsoredPriceAddress } from "@brot/sdk/read";

const RPC = "https://api.devnet.solana.com"; // public, no key; the one URL this script ever calls
const CLOCK = "SysvarC1ock11111111111111111111111111111111";
const FEEDS: Record<string, string> = {
  "SOL/USD": SOL_USD_FEED_HEX,
  "BTC/USD": "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  "ETH/USD": "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
};
const MIN_GAP_MS = 1_100; // at most one request a second, whatever the caller
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastRequest = 0;

async function rpc(method: string, params: unknown[]): Promise<{ result?: any; error?: string }> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = lastRequest + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    try {
      const res = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 429) {
        await sleep(15_000 * (attempt + 1));
        continue;
      }
      const j: any = await res.json();
      return j.error ? { error: String(j.error.message ?? j.error.code) } : { result: j.result };
    } catch (e) {
      await sleep(5_000);
      if (attempt === 3) return { error: String(e) };
    }
  }
  return { error: "429" };
}

const blockTime = async (slot: number) => {
  const a = await rpc("getBlockTime", [slot]);
  return a.error || a.result == null ? null : Number(a.result);
};

async function main() {
  const [out, hoursArg, intervalArg] = process.argv.slice(2);
  if (!out) throw new Error("usage: clock-skew-sampler.ts <out.jsonl> [hours] [intervalSeconds]");
  const hours = Number(hoursArg ?? 5);
  const interval = Number(intervalArg ?? 60) * 1_000;
  const accounts: Record<string, Address> = {};
  for (const [name, feed] of Object.entries(FEEDS)) accounts[name] = await sponsoredPriceAddress(feed);
  const names = Object.keys(accounts);
  const keys = [...names.map((n) => accounts[n]), CLOCK];
  const btCache = new Map<number, number | null>();
  const end = Date.now() + hours * 3_600_000;
  while (Date.now() < end) {
    const cycleStart = Date.now();
    const t0 = Date.now();
    const got = await rpc("getMultipleAccounts", [keys, { encoding: "base64", commitment: "confirmed" }]);
    const t1 = Date.now();
    if (got.error || !got.result) {
      appendFileSync(out, JSON.stringify({ wallMs: t1, error: got.error ?? "empty" }) + "\n");
    } else {
      const value = got.result.value as ({ data: [string, string]; owner: string } | null)[];
      const clock = value[names.length]
        ? new Uint8Array(getBase64Encoder().encode(value[names.length]!.data[0]))
        : null;
      const cv = clock ? new DataView(clock.buffer, clock.byteOffset) : null;
      const clockSlot = cv ? Number(cv.getBigUint64(0, true)) : null;
      const clockTs = cv ? Number(cv.getBigInt64(32, true)) : null;
      const clockBt = clockSlot === null ? null : await blockTime(clockSlot);
      const feeds: Record<string, unknown> = {};
      for (const [i, n] of names.entries()) {
        const acc = value[i];
        if (!acc) {
          feeds[n] = { missing: true };
          continue;
        }
        const d = new Uint8Array(getBase64Encoder().encode(acc.data[0]));
        const v = new DataView(d.buffer, d.byteOffset);
        if (d.length !== 134 || d[40] !== 1) {
          feeds[n] = { unparsed: d.length };
          continue;
        }
        const publishTime = Number(v.getBigInt64(93, true));
        const postedSlot = Number(v.getBigUint64(125, true));
        if (!btCache.has(postedSlot)) btCache.set(postedSlot, await blockTime(postedSlot));
        feeds[n] = { publishTime, postedSlot, postedBlockTime: btCache.get(postedSlot) };
      }
      appendFileSync(
        out,
        JSON.stringify({
          wallMs: Math.round((t0 + t1) / 2),
          ctxSlot: got.result.context.slot,
          clockSlot,
          clockTs,
          clockBt,
          feeds,
        }) + "\n",
      );
    }
    await sleep(Math.max(0, interval - (Date.now() - cycleStart)));
  }
}
await main();

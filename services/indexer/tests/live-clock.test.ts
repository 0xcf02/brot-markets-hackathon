/**
 * Purpose: the indexer's live read (live.ts) with the Clock sysvar folded into its batch (the RPC credit cut of
 *          2026-11-18), no cluster: one `getMultipleAccounts` at `finalized` with the Clock first and no call of its
 *          own, also when no campaign is open; the clock decoded from its bytes; past 99 campaigns a second call, in
 *          order; an account that is not a campaign of the program left out; a missing Clock refused.
 * Version: 0.1.0
 * Sprint:  RPC credit cut, 2026-11-18
 */
import { describe, expect, test } from "bun:test";
import { getAddressDecoder, getBase64Decoder, type Address } from "@solana/kit";
import {
  ACCOUNT_LEN,
  ACCOUNT_TAG,
  CLOCK_SYSVAR_ID,
  getCampaignDecoder,
  LAYOUT_VERSION,
  PROGRAM_ID,
  Status,
  type SolanaRpc,
} from "@brot/sdk/read";

import * as A from "../../../packages/sdk/src/idl/generated/accounts";
import { liveReader } from "../src/live";

const KEY = (n: number): Address =>
  getAddressDecoder().decode(Uint8Array.from({ length: 32 }, (_, i) => [5, n >> 8, n & 255][i] ?? 3));
const campaign = (id: number) =>
  new Uint8Array(
    A.getCampaignEncoder().encode({
      ...getCampaignDecoder().decode(new Uint8Array(ACCOUNT_LEN.campaign)),
      ...{ tag: ACCOUNT_TAG.campaign, version: LAYOUT_VERSION.campaign, id: BigInt(id), status: Status.Open },
    }),
  );

function chain(withClock = true) {
  const accounts = new Map<string, { owner: string; data: Uint8Array }>();
  const clock = new Uint8Array(40);
  new DataView(clock.buffer).setBigUint64(0, 777n, true);
  new DataView(clock.buffer).setBigUint64(16, 9n, true);
  new DataView(clock.buffer).setBigInt64(32, 1_800_000_000n, true);
  if (withClock) accounts.set(CLOCK_SYSVAR_ID, { owner: "Sysvar1111111111111111111111111111111111111", data: clock });
  const calls: { keys: string[]; commitment: string }[] = [];
  const rpc = {
    getAccountInfo: () => {
      throw new Error("no account is read on its own");
    },
    getMultipleAccounts: (keys: string[], o: { commitment: string }) => ({
      send: async () => {
        calls.push({ keys, commitment: o.commitment });
        if (keys.length > 100) throw new Error("more than 100 keys");
        const value = keys.map((k) => {
          const a = accounts.get(k);
          return a ? { owner: a.owner, lamports: 1n, data: [getBase64Decoder().decode(a.data), "base64"] } : null;
        });
        return { context: { slot: 777n }, value };
      },
    }),
  };
  return { rpc: rpc as unknown as SolanaRpc, accounts, calls };
}

describe("the live read folds the clock into its batch", () => {
  test("no campaign open: one call, the Clock alone, at finalized", async () => {
    const c = chain();
    const live = await liveReader(c.rpc, 1_000)([]);
    expect(live.chain).toEqual({ slot: 777n, epoch: 9n, unixTimestamp: 1_800_000_000n });
    expect(c.calls).toEqual([{ keys: [CLOCK_SYSVAR_ID], commitment: "finalized" }]);
  });

  test("the campaigns after the Clock, 100 keys a call, each decoded in its own place", async () => {
    const c = chain();
    const open = Array.from({ length: 150 }, (_, n) => KEY(n));
    open.forEach((at, n) => c.accounts.set(at, { owner: PROGRAM_ID, data: campaign(n + 1) }));
    c.accounts.set(open[3], { owner: KEY(999), data: campaign(4) }); // another owner: left out
    c.accounts.delete(open[7]); // closed meanwhile
    const live = await liveReader(c.rpc, 1_000)(open);
    expect(c.calls.map((x) => x.keys.length)).toEqual([100, 51]);
    expect(c.calls[0].keys[0]).toBe(CLOCK_SYSVAR_ID);
    expect(live.accounts.size).toBe(148);
    expect(live.accounts.get(open[120])?.id).toBe(121n);
    expect(live.accounts.get(open[99])?.id).toBe(100n);
    expect(live.accounts.has(open[3]) || live.accounts.has(open[7])).toBe(false);
    expect(live.now.size).toBe(148);
  });

  test("a missing Clock sysvar is refused", async () => {
    const c = chain(false);
    await expect(liveReader(c.rpc, 1_000)([KEY(1)])).rejects.toThrow("the Clock sysvar is missing");
  });
});

/**
 * Purpose: the cluster stamp (Sprint 32's third review; src/cluster.ts, db/store.ts's `stampGenesis`), no cluster: an
 *          RPC's genesis hash, with `fork:` before it when its `getVersion` names a surfnet (a fork answers the hash of
 *          the cluster it copies); a stamp written on an empty file only, the same one accepted again, another refused,
 *          and a file that already holds rows with no stamp refused, since which RPC built them cannot be told.
 * Version: 0.1.0
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { describe, expect, test } from "bun:test";
import type { SolanaRpc } from "@brot/sdk/read";

import { clusterStampOf, FORK } from "../src/cluster";
import { genesisOf, openStore, stampGenesis } from "../src/db/store";

const MAINNET = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const rpcOf = (version: Record<string, unknown>) =>
  ({
    getGenesisHash: () => ({ send: async () => MAINNET }),
    getVersion: () => ({ send: async () => version }),
  }) as unknown as SolanaRpc;

describe("the cluster stamp", () => {
  test("a node's genesis hash, and a Surfpool fork's with `fork:` before it", async () => {
    expect(await clusterStampOf(rpcOf({ "solana-core": "3.1.10" }))).toBe(MAINNET);
    const fork = rpcOf({ "solana-core": "3.1.10", "surfnet-version": "1.6.0" });
    expect(await clusterStampOf(fork)).toBe(`${FORK}${MAINNET}`);
  });

  test("written on an empty file once; the same accepted again, another refused, rows without one refused", () => {
    const store = openStore(":memory:");
    expect(genesisOf(store)).toBeNull();
    stampGenesis(store, MAINNET);
    stampGenesis(store, MAINNET);
    expect(() => stampGenesis(store, `${FORK}${MAINNET}`)).toThrow("start a new file");
    expect(genesisOf(store)).toBe(MAINNET);
    const unstamped = openStore(":memory:");
    unstamped.db.run("INSERT INTO signatures (signature, slot, ord, failed, state) VALUES ('s', 1, 1, 0, 'done')");
    expect(() => stampGenesis(unstamped, MAINNET)).toThrow("holds rows but names no cluster");
  });
});

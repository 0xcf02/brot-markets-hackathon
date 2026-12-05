/**
 * Purpose: the indexer's start refuses an RPC of another cluster than INDEXER_CLUSTER names (Sprint 57's fix round, red team M1:
 *          reading ahead of the program removed the `not-on-cluster` signal, so a file would otherwise take another cluster's
 *          events in silence). `checkClusterStamp` compares the stamp the start already read (the genesis hash, or `fork:` before
 *          it for a Surfpool fork) with the keeper's own genesis table: a match passes; a mismatch, either way round, throws
 *          `ClusterMismatch` naming the variable and never an URL; `local` accepts a fork and a local validator and refuses both real
 *          clusters; an unset name is devnet, as it always was; a name the SDK does not know throws as the config does. No cluster.
 * Version: 0.1.0
 * Sprint:  57 (lane qs, the fix round)
 */
import { describe, expect, test } from "bun:test";

import { GENESIS } from "../../keeper/src/cluster-check";
import { checkClusterStamp } from "../src/cluster";

const LOCAL = "LocalValidatorGenesisForTests11111111111111111";

describe("the indexer's start check of its cluster", () => {
  test("a match passes: devnet, mainnet and its beta name, and the unset default (devnet)", () => {
    expect(() => checkClusterStamp(GENESIS.devnet, "devnet")).not.toThrow();
    expect(() => checkClusterStamp(GENESIS.devnet, undefined)).not.toThrow();
    expect(() => checkClusterStamp(GENESIS.devnet, "  ")).not.toThrow();
    expect(() => checkClusterStamp(GENESIS.mainnet, "mainnet")).not.toThrow();
    expect(() => checkClusterStamp(GENESIS.mainnet, "mainnet-beta")).not.toThrow();
  });

  test("a mismatch, either way round, throws ClusterMismatch naming the variable", () => {
    for (const [stamp, raw] of [
      [GENESIS.mainnet, "devnet"],
      [GENESIS.devnet, "mainnet"],
      [GENESIS.mainnet, undefined],
      [LOCAL, "devnet"],
      [LOCAL, "mainnet"],
      [`fork:${GENESIS.mainnet}`, "mainnet"], // a fork is not the cluster it copies
    ] as const) {
      let error: Error | null = null;
      try {
        checkClusterStamp(stamp, raw);
      } catch (caught) {
        error = caught as Error;
      }
      expect([stamp, raw, error?.name]).toEqual([stamp, raw, "ClusterMismatch"]);
      expect(error?.message).toContain("INDEXER_CLUSTER");
      expect(error?.message).not.toContain(stamp);
    }
  });

  test("local takes a local validator and a fork of either cluster, and refuses both real clusters", () => {
    expect(() => checkClusterStamp(LOCAL, "local")).not.toThrow();
    expect(() => checkClusterStamp(`fork:${GENESIS.mainnet}`, "local")).not.toThrow();
    expect(() => checkClusterStamp(`fork:${GENESIS.devnet}`, "local")).not.toThrow();
    for (const [stamp, name] of [
      [GENESIS.devnet, "devnet"],
      [GENESIS.mainnet, "mainnet"],
    ] as const)
      expect(() => checkClusterStamp(stamp, "local")).toThrow(`INDEXER_CLUSTER is local but the RPC is ${name}`);
  });

  test("a name the SDK does not know throws, as the config's mapper does; the variable's name can be changed", () => {
    expect(() => checkClusterStamp(GENESIS.devnet, "testnet")).toThrow("unknown cluster");
    expect(() => checkClusterStamp(GENESIS.mainnet, "devnet", "REBUILD_CLUSTER")).toThrow("REBUILD_CLUSTER");
  });
});

/**
 * Purpose: what the keeper reads of the pots costs nothing while there is no pot (QUESTION-FORMATS-SPEC 1.0.5 section 3.4;
 *          Sprint 50, lane qs; the free RPC plan: no pot, no read), through a counting RPC: no call at all with no config,
 *          one with no formats section, or with only kind 19's two formats on; with a pot format on, one
 *          `getProgramAccounts` and then at most one an hour, backing off to a day after a failure; a known pot is read
 *          with its Cake in one `getMultipleAccounts` a cycle and forgotten once its account is closed. No cluster.
 * Version: 0.1.0
 * Sprint:  50 (lane qs)
 */
import { describe, expect, test } from "bun:test";
import type { GlobalConfig, SolanaRpc } from "@brot/sdk/read";

import { getFormatsSectionEncoder } from "../../../packages/sdk/src/idl/generated/types";
import {
  createPotScan,
  DISCOVER_EVERY_MS,
  DISCOVER_FAIL_FIRST_MS,
  DISCOVER_FAIL_MAX_MS,
  discoverEveryMs,
  potFormatsOn,
  readPots,
} from "../src/pot-chain";

/** A config whose reserve holds the formats section with `enabled` formats on (`set` false: fail closed). */
function config(enabled: number, set = true): GlobalConfig {
  const section = getFormatsSectionEncoder().encode({
    ...{ sectionSet: set, formatsEnabled: enabled, publicKinds: 0, publicSources: 0, feeCapBps: 500 },
    ...{ priceGraceSecs: 86_400, counterGraceSecs: 300, cakeMinEntrySecs: 900, cakeMinWindowSecs: 900 },
    ...{ subjectFloorsUsd: Array(14).fill(0n), maxSubjects: 10, maxAnswers: 8, priceFailureHouse: false },
    reserved: new Uint8Array(14),
  });
  return { reserved: Uint8Array.from([...section, ...new Uint8Array(400)]) } as unknown as GlobalConfig;
}

/** An RPC that answers nothing and counts the calls it gets. */
function counting(o: { fail?: () => boolean; message?: string } = {}) {
  const calls = { program: 0, accounts: 0 };
  const rpc = {
    getProgramAccounts: () => ({
      send: async () => {
        calls.program++;
        if (o.fail?.()) throw new Error(o.message ?? "429 too many requests");
        return [];
      },
    }),
    getMultipleAccounts: () => ({
      send: async () => {
        calls.accounts++;
        return { value: [] };
      },
    }),
  } as unknown as SolanaRpc;
  return { rpc, calls };
}

const F4 = 0b100;
const H = DISCOVER_EVERY_MS;

describe("the pots the keeper reads", () => {
  test("a pot format is on only when a bit past kind 19's two formats is set, in a set section", () => {
    expect([null, config(0), config(0b11), config(F4, false)].map(potFormatsOn)).toEqual([false, false, false, false]);
    expect([config(F4), config(0b111), config(1 << 8)].map(potFormatsOn)).toEqual([true, true, true]);
  });

  test("nothing is read while no pot format is on and no pot is known: not one call, however many cycles", async () => {
    const { rpc, calls } = counting();
    const scan = createPotScan();
    for (const c of [null, config(0), config(0b11), config(F4, false)])
      for (let cycle = 0; cycle < 5; cycle++) expect(await readPots(rpc, scan, c, cycle * H)).toEqual([]);
    expect(calls).toEqual({ program: 0, accounts: 0 });
  });

  test("with a pot format on, one discovery, then at most one an hour; an empty answer reads no account", async () => {
    const { rpc, calls } = counting();
    const scan = createPotScan();
    for (const at of [0, 1_000, 60_000, H - 1]) await readPots(rpc, scan, config(F4), at);
    expect(calls).toEqual({ program: 1, accounts: 0 });
    await readPots(rpc, scan, config(F4), H);
    await readPots(rpc, scan, config(F4), H + 5);
    expect(calls).toEqual({ program: 2, accounts: 0 });
  });

  test("a failed discovery with nothing known is thrown; its wait never passes a quarter of the smallest grace", async () => {
    let failing = true;
    const { rpc, calls } = counting({ fail: () => failing, message: "node is down" });
    const scan = createPotScan();
    const quiet = { log: () => {} };
    await expect(readPots(rpc, scan, config(F4), 0, quiet)).rejects.toThrow("node is down");
    expect(scan.nextAt).toBe(DISCOVER_FAIL_FIRST_MS);
    for (const at of [1, DISCOVER_FAIL_FIRST_MS - 1]) expect(await readPots(rpc, scan, config(F4), at)).toEqual([]);
    expect(calls.program).toBe(1); // nothing is tried between its waits
    let now = scan.nextAt;
    for (let i = 0; i < 8; i++) {
      await expect(readPots(rpc, scan, config(F4), now, quiet)).rejects.toThrow("node is down");
      expect(scan.nextAt - now).toBeLessThanOrEqual(DISCOVER_FAIL_MAX_MS);
      now = scan.nextAt;
    }
    failing = false;
    expect(await readPots(rpc, scan, config(F4), now)).toEqual([]);
    expect([scan.failures, scan.nextAt - now]).toEqual([0, discoverEveryMs(config(F4))]); // back to its cadence
  });

  test("a known pot is read with its Cake in one call a cycle; its account gone is forgotten after a second read", async () => {
    const { rpc, calls } = counting();
    const scan = createPotScan();
    scan.known.add("11111111111111111111111111111115");
    expect(await readPots(rpc, scan, config(0), 0)).toEqual([]); // a known pot is read whatever the config says
    expect(calls).toEqual({ program: 1, accounts: 1 });
    expect(scan.known.size).toBe(1); // the fake chain holds no account, but one read is not enough to forget it
    expect(await readPots(rpc, scan, config(0), 1)).toEqual([]);
    expect(scan.known.size).toBe(0); // a second read in a row: closed, so forgotten
    expect(await readPots(rpc, scan, config(0), 2)).toEqual([]);
    expect(calls).toEqual({ program: 1, accounts: 2 }); // and nothing is read once none is known
  });
});

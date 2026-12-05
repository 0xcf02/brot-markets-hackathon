/**
 * Purpose: the keeper never misses a pot's baseline for want of a discovery (Sprint 50, lane qs, the fix round: red team
 *          RT-4, diff audit H2, coordinator M4), through a counting RPC and a fake clock one cycle (60 s) a tick: four
 *          failed discoveries in a row, then recovery, find a pot opened right after the last good one inside the smallest
 *          price grace (3,600 s); a transient failure is retried within the cycle; a failure is logged and alerted after
 *          three; the cycle's read of the known pots is retried; and the cost is stated and counted: nothing with no pot
 *          format on and no pot known, 24 `getProgramAccounts` a day with a format on and the default grace, 96 with the
 *          grace at its minimum, and no other call. Each fails at 295de9d2.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import { describe, expect, test } from "bun:test";
import type { GlobalConfig, SolanaRpc } from "@brot/sdk/read";

import { getFormatsSectionEncoder } from "../../../packages/sdk/src/idl/generated/types";
import { createPotScan, readPots } from "../src/pot-chain";

/** A config with a pot format on (`bit` 2) and the price grace `grace`. */
function config(grace: number, enabled = 0b100): GlobalConfig {
  const section = getFormatsSectionEncoder().encode({
    ...{ sectionSet: true, formatsEnabled: enabled, publicKinds: 0, publicSources: 0, feeCapBps: 500 },
    ...{ priceGraceSecs: grace, counterGraceSecs: 300, cakeMinEntrySecs: 900, cakeMinWindowSecs: 900 },
    ...{ subjectFloorsUsd: Array(14).fill(0n), maxSubjects: 10, maxAnswers: 8, priceFailureHouse: false },
    reserved: new Uint8Array(14),
  });
  return { reserved: Uint8Array.from([...section, ...new Uint8Array(400)]) } as unknown as GlobalConfig;
}

/** An RPC whose `getProgramAccounts` and `getMultipleAccounts` fail as `failing` says, counting both. */
function counting(failing: (call: number, method: string) => string | null = () => null) {
  const calls = { program: 0, accounts: 0 };
  const send = (method: "program" | "accounts", value: unknown) => ({
    send: async () => {
      calls[method]++;
      const why = failing(calls[method], method);
      if (why) throw new Error(why);
      return value;
    },
  });
  const rpc = {
    getProgramAccounts: () => send("program", []),
    getMultipleAccounts: () => send("accounts", { value: [] }),
  } as unknown as SolanaRpc;
  return { rpc, calls };
}

const CYCLE_MS = 60_000;
const MIN_GRACE = 3_600;
const quiet = { log: () => {} };

describe("a pot opened during an RPC outage is found inside its grace", () => {
  test("four failed discoveries, then the RPC back: found within the smallest grace of the pot's opening", async () => {
    const outage = { from: 900_000, failures: 0, until: 4 }; // the first discovery is good; the next four fail
    let healthy = true;
    const probe = {
      getProgramAccounts: () => ({
        send: async () => {
          if (!healthy) throw new Error("node is down");
          return [];
        },
      }),
      getMultipleAccounts: () => ({ send: async () => ({ value: [] }) }),
    } as unknown as SolanaRpc;
    const scan = createPotScan();
    const c = config(MIN_GRACE);
    const opened = 1_000; // a pot is opened one second after the last good discovery
    let foundAt: number | null = null;
    let wasDown = false;
    for (let t = 0; t <= 4 * 3_600_000 && foundAt === null; t += CYCLE_MS) {
      const failedBefore = scan.failures;
      healthy = !(t >= outage.from && outage.failures < outage.until);
      try {
        await readPots(probe, scan, c, t, quiet);
      } catch {
        /* nothing known: the cycle logs it and goes on */
      }
      if (scan.failures > failedBefore) outage.failures++;
      wasDown ||= outage.failures >= outage.until;
      if (wasDown && scan.failures === 0 && t > outage.from) foundAt = t; // a discovery that succeeded after the outage
    }
    expect(foundAt).not.toBeNull();
    expect((foundAt! - opened) / 1_000).toBeLessThanOrEqual(MIN_GRACE);
  });

  test("a transient failure is retried within the cycle: the discovery succeeds, no back-off starts", async () => {
    const { rpc, calls } = counting((n, m) => (m === "program" && n === 1 ? "429 too many requests" : null));
    const scan = createPotScan();
    await readPots(rpc, scan, config(86_400), 0, quiet);
    expect([calls.program, scan.failures]).toEqual([2, 0]);
  });

  test("a failure is logged each time and alerted from the third in a row", async () => {
    const { rpc } = counting((_, m) => (m === "program" ? "node is down" : null));
    const alerts: string[] = [];
    const logs: string[] = [];
    const observe = {
      log: (event: string) => void logs.push(event),
      alerter: { alert: (kind: string, key: string) => alerts.push(`${kind}:${key}`) > 0 },
    };
    const scan = createPotScan();
    let now = 0;
    for (let i = 0; i < 3; i++) {
      await expect(readPots(rpc, scan, config(86_400), now, observe)).rejects.toThrow("node is down");
      expect(alerts.length).toBe(i < 2 ? 0 : 1);
      now = scan.nextAt;
    }
    expect([logs.length, alerts]).toEqual([3, ["pot_read_failed:discovery"]]);
  });

  test("a known pot's read is retried within the cycle: one 429 drops no pot's turn", async () => {
    const { rpc, calls } = counting((n, m) => (m === "accounts" && n === 1 ? "429 too many requests" : null));
    const scan = createPotScan();
    scan.known.add("11111111111111111111111111111115");
    scan.nextAt = Number.MAX_SAFE_INTEGER; // no discovery in this cycle
    await readPots(rpc, scan, config(86_400), 0, quiet);
    expect(calls.accounts).toBe(2);
  });
});

describe("what a format on costs, counted", () => {
  const day = async (c: GlobalConfig | null) => {
    const { rpc, calls } = counting();
    const scan = createPotScan();
    for (let t = 0; t < 24 * 3_600_000; t += CYCLE_MS) await readPots(rpc, scan, c, t, quiet);
    return calls;
  };

  test("no pot format on and no pot known: not one call in a day", async () => {
    expect(await day(null)).toEqual({ program: 0, accounts: 0 });
    expect(await day(config(86_400, 0b11))).toEqual({ program: 0, accounts: 0 }); // only kind 19's two formats
  });

  test("a format on and no pot: 24 filtered getProgramAccounts a day (default grace), 96 with the minimum grace", async () => {
    expect(await day(config(86_400))).toEqual({ program: 24, accounts: 0 });
    expect(await day(config(MIN_GRACE))).toEqual({ program: 96, accounts: 0 });
  });
});

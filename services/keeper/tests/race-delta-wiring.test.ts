/**
 * Purpose: three wiring gaps of the delta round (Sprint 51, lane qs; red team D6, D9, D12): a curve the reader refuses, or a missing
 *          curve account, is stuck, logged and alerted instead of skipped in silence; `cakeSetup` hands the keeper's send gate to
 *          F9's crossings, so a standby arms nothing and reads no Clock for one; the published touch script takes its RPC URL from
 *          a file or the environment and says only where it came from, never the URL. The fix's absence fails each test.
 * Version: 0.1.0
 * Sprint:  51 (lane qs: the delta round)
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DBC_PROGRAM_ID, type SolanaRpc } from "@brot/sdk/read";

import { fixtureBytes } from "../../../tests/brot/readers";
import { rpcUrlOf } from "../scripts/race-record";
import { cakeSetup } from "../src/cake-setup";
import { raceStamps } from "../src/race-stamps";
import { KEY } from "./kit/accounts";
import { ACTUAL_MS, deadlineIn, S0 } from "./kit/clock-sim";
import { harness, when } from "./kit/crossing-kit";
import { DEADLINE, OPEN, race, taskOf } from "./kit/race-fixture";

const M = 60n;
type T = Awaited<ReturnType<typeof taskOf>>;
const poll = async (t: T, from: bigint, to: bigint) => {
  for (let now = from; now < to; now += 600n) {
    (t.task.view.chain as { unixTimestamp: bigint }).unixTimestamp = now;
    await raceStamps(t.task);
  }
};

describe("D6: a curve the keeper cannot read is not a curve that has not graduated", () => {
  const graduated = () => {
    const data = fixtureBytes("dbc-pool-stage0");
    new DataView(data.buffer).setUint8(308, 1);
    new DataView(data.buffer).setBigUint64(344, OPEN + 20n * M, true);
    return data;
  };

  test("a curve whose bytes the reader refuses: nothing sent, but logged and alerted as stuck before the book closes", async () => {
    const t = await taskOf(race({ curves: true, targets: [0n, 0n] }), OPEN + 30n * M, null);
    t.fake.held.set(String(KEY(24)), { owner: DBC_PROGRAM_ID as string, data: graduated().slice(0, 200) });
    t.fake.held.set(String(KEY(25)), { owner: DBC_PROGRAM_ID as string, data: fixtureBytes("dbc-pool-stage0") });
    await poll(t, OPEN + 30n * M, DEADLINE + 3_600n);
    expect(t.fake.sent.length).toBe(0);
    expect(t.logs.some((l) => String(l.detail).includes("curve of subject 0"))).toBe(true);
    expect(t.details.find((d) => d.stage === "stuck")).toMatchObject({ what: "stamp", runbook: "race-scan-behind" });
    expect(t.alerts.some((a) => a.includes(":closing:"))).toBe(true); // and the marks fire as for any unread race
  });

  test("a missing curve account is the same", async () => {
    const t = await taskOf(race({ curves: true, targets: [0n, 0n] }), OPEN + 30n * M, null);
    t.fake.held.set(String(KEY(25)), { owner: DBC_PROGRAM_ID as string, data: fixtureBytes("dbc-pool-stage0") });
    await poll(t, OPEN + 30n * M, OPEN + 60n * M);
    expect(t.details.find((d) => d.stage === "stuck")?.why).toContain("missing");
  });

  test("curves that read fine are not stuck", async () => {
    const t = await taskOf(race({ curves: true, targets: [0n, 0n] }), OPEN + 30n * M, null);
    for (const i of [0, 1])
      t.fake.held.set(String(KEY(24 + i)), { owner: DBC_PROGRAM_ID as string, data: fixtureBytes("dbc-pool-stage0") });
    await poll(t, OPEN + 30n * M, OPEN + 60n * M);
    expect(t.alerts).toEqual([]);
  });
});

describe("D9: a standby arms no crossing", () => {
  /** An RPC that counts every call and answers none: a keeper that reads the Clock shows in `calls`. */
  const counting = () => {
    const calls: string[] = [];
    const rpc = new Proxy(
      {},
      {
        get: (_, method) => () => ({
          send: async () => (calls.push(String(method)), Promise.reject(new Error("no cluster"))),
        }),
      },
    ) as unknown as SolanaRpc;
    return { rpc, calls };
  };
  const setup = (active?: () => boolean) => {
    const { rpc, calls } = counting();
    const alerter = { alert: () => true };
    const o = {
      ...{ rpc, payer: { address: KEY(1) } as never, alerter, log: () => {}, landingFor: () => ({}) as never },
      off: false,
      cluster: "devnet",
      setup: { off: true as const },
    };
    return { calls, crossings: cakeSetup({ ...o, ...(active ? { active } : {}) }).crossings! };
  };

  test("with the gate closed the crossings are planned and read nothing; with it open they read", async () => {
    const h = await harness(ACTUAL_MS);
    const due = when({ field: 0, n: S0 - 1n, d: deadlineIn(600) }); // already crossed: due at once
    const standby = setup(() => false);
    expect(await standby.crossings.plan(h.view(due), h.landing, h.c.now())).toBe(0);
    expect(standby.calls).toEqual([]);
    const primary = setup();
    await primary.crossings.plan(h.view(due), h.landing, h.c.now()).catch(() => 0);
    expect(primary.calls.length).toBeGreaterThan(0);
    standby.crossings.stop();
    primary.crossings.stop();
  });
});

describe("D12: the touch script's RPC URL", () => {
  test("a file wins over the environment and argv; none of them is the answer's `from` but the source", () => {
    const dir = mkdtempSync(join(tmpdir(), "qs51-rpc-"));
    try {
      const file = join(dir, "rpc-url");
      writeFileSync(file, "https://rpc.example/?api-key=SECRET\n");
      const env = { RPC_URL_FILE: file, RPC_URL: "https://env.example/?k=ENV" };
      expect(rpcUrlOf("https://argv.example/", env)).toEqual({
        url: "https://rpc.example/?api-key=SECRET",
        from: "RPC_URL_FILE",
      });
      expect(rpcUrlOf("https://argv.example/", { RPC_URL: env.RPC_URL })).toEqual({
        url: env.RPC_URL,
        from: "RPC_URL",
      });
      expect(rpcUrlOf("https://argv.example/", {})).toEqual({ url: "https://argv.example/", from: "--rpc" });
      expect(rpcUrlOf(undefined, {}).from).toBe("the public devnet");
      writeFileSync(file, "\n");
      expect(() => rpcUrlOf(undefined, { RPC_URL_FILE: file })).toThrow("empty");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the script prints only where the URL came from, never the URL or its host", async () => {
    const source = await Bun.file(join(import.meta.dir, "../scripts/race-record.ts")).text();
    expect(source).not.toMatch(/new URL\(rpc/);
    expect(source).toContain("rpc: rpc.from");
  });
});

/**
 * Purpose: the keeper's per-cycle reads trimmed by the RPC audit (2026-11-18): the rent minimum asked once per client
 *          and size (`rentOnce`, a failure forgotten), the Clock decoded from a batch's bytes (`chainTimeOf`), a step's
 *          accounts taken from the cycle's batches unless the keeper sent something since (`readAgain`), Pyth's
 *          programs read hourly (`hourly`), and both sweeps deciding from the head batch, with no simulation, no
 *          blockhash and no read when there is nothing to sweep. Fake RPCs that count, or refuse, every call.
 * Version: 0.1.0
 * Sprint:  RPC audit, 2026-11-18
 */
import { describe, expect, test } from "bun:test";
import { getAddressEncoder, type Address } from "@solana/kit";
import {
  SPL_TOKEN_PROGRAM_ID,
  chainTimeOf,
  feeVaultAddress,
  feeVaultTokenAddress,
  rentOnce,
  type SolanaRpc,
} from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { Backoff, DailyClock } from "../src/backoff";
import type { ChainView, Held } from "../src/chain";
import { readAgain } from "../src/chain";
import { hourly, type PythReport } from "../src/pyth-watch";
import { sendCount } from "../src/send";
import type { SettleContext, SettleReport } from "../src/settle";
import { sweep } from "../src/settle-tail";
import { sweepUsdc, USDC_SWEEP_MIN_UNITS } from "../src/sweep-usdc";
import { configWith, KEY } from "./kit/accounts";

/** An RPC that answers `answers` (method → result) and counts every call; any other method throws. */
function countingRpc(answers: Record<string, (params: unknown[]) => unknown> = {}) {
  const calls: string[] = [];
  const rpc = new Proxy({} as SolanaRpc, {
    get:
      (_, method: string) =>
      (...params: unknown[]) => ({
        send: async () => {
          calls.push(method);
          const answer = answers[method];
          if (!answer) throw new Error(`unexpected ${method}`);
          return answer(params);
        },
      }),
  });
  return { rpc, calls };
}

const held = (at: string, lamports: bigint, data: Uint8Array = new Uint8Array(), owner: string = KEY(0)): Held => ({
  address: at,
  owner: owner as Address,
  data,
  lamports,
});

/** A view whose batches read `accounts`, read just now (nothing sent since). */
function viewOf(accounts: Held[], wanted: string[] = []): ChainView {
  return {
    accounts: new Map(accounts.map((a) => [a.address, a])),
    sentAtRead: sendCount(),
    want: (addresses: readonly string[]) => void wanted.push(...addresses),
  } as unknown as ChainView;
}

describe("rentOnce", () => {
  test("asked once per client and size; another client asks again; a failure is forgotten", async () => {
    let fail = true;
    const { rpc, calls } = countingRpc({
      getMinimumBalanceForRentExemption: ([size]) => {
        if (size === 165n && fail) throw new Error("429");
        return 890_880n + BigInt(size as bigint);
      },
    });
    expect(await rentOnce(rpc, 0)).toBe(890_880n);
    expect(await rentOnce(rpc, 0)).toBe(890_880n);
    expect(calls).toEqual(["getMinimumBalanceForRentExemption"]);
    await expect(rentOnce(rpc, 165)).rejects.toThrow("429");
    fail = false;
    expect(await rentOnce(rpc, 165)).toBe(891_045n);
    expect(await rentOnce(rpc, 165)).toBe(891_045n);
    expect(calls).toHaveLength(3);
    const other = countingRpc({ getMinimumBalanceForRentExemption: () => 1n });
    expect(await rentOnce(other.rpc, 0)).toBe(1n);
    expect(other.calls).toHaveLength(1);
  });
});

describe("chainTimeOf", () => {
  test("the Clock sysvar's slot, epoch and Unix time from its 40 bytes", () => {
    const data = new Uint8Array(40);
    const view = new DataView(data.buffer);
    view.setBigUint64(0, 7_000n, true);
    view.setBigInt64(8, 1_700_000_000n, true); // epoch start: skipped
    view.setBigUint64(16, 31n, true);
    view.setBigUint64(24, 32n, true); // leader schedule epoch: skipped
    view.setBigInt64(32, 1_800_000_000n, true);
    expect(chainTimeOf(data)).toEqual({ slot: 7_000n, epoch: 31n, unixTimestamp: 1_800_000_000n });
  });
});

describe("readAgain", () => {
  test("the cycle's batches when they hold every address and nothing was sent since; a read otherwise", async () => {
    const wanted: string[] = [];
    const view = viewOf([held(KEY(1), 5n), held(KEY(2), 6n)], wanted);
    const refusing = countingRpc();
    const kept = await readAgain(refusing.rpc, view, [KEY(1), KEY(2)]);
    expect([kept.calls, kept.accounts.get(KEY(2))?.lamports, refusing.calls]).toEqual([0, 6n, []]);
    expect(wanted).toEqual([KEY(1), KEY(2)]); // they join the next head batch
    const reading = countingRpc({ getMultipleAccounts: ([list]) => ({ value: (list as string[]).map(() => null) }) });
    expect((await readAgain(reading.rpc, view, [KEY(1), KEY(3)])).accounts.get(KEY(3))).toBeNull();
    const stale = { ...view, sentAtRead: sendCount() - 1 } as ChainView;
    expect((await readAgain(reading.rpc, stale, [KEY(1)])).accounts.get(KEY(1))).toBeNull();
    expect((await readAgain(reading.rpc, undefined, [KEY(1)])).calls).toBe(1);
    expect(reading.calls).toEqual(["getMultipleAccounts", "getMultipleAccounts", "getMultipleAccounts"]);
  });
});

describe("the hourly Pyth watch", () => {
  test("read once an hour, the last report between reads; a read that throws is tried at the next check", async () => {
    let wall = 0;
    let reads = 0;
    let fail = false;
    const report = { receiver: { error: "x" }, pushOracle: { error: "y" } } as PythReport;
    const watch = hourly(
      { check: async () => (reads++, fail ? Promise.reject(new Error("429")) : report) },
      3_600_000,
      () => wall,
    );
    const rpc = countingRpc().rpc;
    expect(await watch.check(rpc)).toBe(report);
    wall += 3_599_999;
    expect(await watch.check(rpc)).toBe(report);
    expect(reads).toBe(1);
    wall += 1;
    fail = true;
    await expect(watch.check(rpc)).rejects.toThrow("429");
    fail = false;
    expect(await watch.check(rpc)).toBe(report);
    expect(reads).toBe(3);
  });
});

/** A token account of `mint` owned by `owner` holding `units`, initialized (spl-token's layout). */
function tokenAccount(mint: Address, owner: Address, units: bigint): Uint8Array {
  const data = new Uint8Array(165);
  data.set(getAddressEncoder().encode(mint), 0);
  data.set(getAddressEncoder().encode(owner), 32);
  new DataView(data.buffer).setBigUint64(64, units, true);
  data[108] = 1;
  return data;
}

function settleCtx(rpc: SolanaRpc, logs: string[] = []): SettleContext {
  return {
    landing: { rpc, payer: { address: KEY(4) } as never, dryRun: false, fees: {} as never, batchMax: 10 },
    enabled: true,
    backoff: new Backoff(0, 0),
    claims: new DailyClock(),
    sweepMinLamports: 0n,
    log: (event) => void logs.push(event),
  };
}

const emptyReport = (): SettleReport =>
  ({ enabled: true, pending: {}, landed: 0, wouldSend: 0, refused: 0, failed: 0 }) as unknown as SettleReport;

describe("the sweeps decide from the head batch", () => {
  test("SOL: the fee vault's lamports from the batch, the rent once; nothing to sweep, nothing simulated", async () => {
    const { rpc, calls } = countingRpc({ getMinimumBalanceForRentExemption: () => 890_880n });
    const vault = await feeVaultAddress();
    const report = emptyReport();
    for (let i = 0; i < 3; i++) await sweep(settleCtx(rpc), viewOf([held(vault, 891_000n)]), KEY(5), report);
    expect(calls).toEqual(["getMinimumBalanceForRentExemption"]);
    expect(report).toMatchObject({ landed: 0, refused: 0, failed: 0 });
  });

  test("USDC: under the minimum, or the recipient's ATA unusable, no call at all", async () => {
    const mint = KEY(7);
    const config = configWith({ usdcMint: mint, feeRecipient: KEY(5) });
    const [feeToken, to] = [await feeVaultTokenAddress(mint), await ataAddress(KEY(5), mint)];
    const vaultToken = (units: bigint) =>
      held(feeToken, 2_039_280n, tokenAccount(mint, feeToken, units), SPL_TOKEN_PROGRAM_ID);
    const { rpc, calls } = countingRpc();
    const logs: string[] = [];
    const under = viewOf([vaultToken(USDC_SWEEP_MIN_UNITS - 1n), held(to, 0n)]);
    expect(await sweepUsdc(settleCtx(rpc, logs), config, under)).toEqual([]);
    const noAta = viewOf([vaultToken(USDC_SWEEP_MIN_UNITS), held(to, 0n)]); // the recipient's ATA not a token account
    expect(await sweepUsdc(settleCtx(rpc, logs), config, noAta)).toEqual([]);
    expect(logs).toEqual(["sweep-usdc-waits"]);
    expect(calls).toEqual([]); // no read, no blockhash, no simulation
  });
});

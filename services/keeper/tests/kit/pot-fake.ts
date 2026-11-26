/**
 * Purpose: pots as their accounts hold them and a fake RPC that counts every call (Sprint 50, lane qs, the fix round), for
 *          the keeper's tests of the run's bounds, its rotation and what a waiting pot costs, where no binary is needed:
 *          `pot(n, over)` a pot in settlement (the shape of pot-plan.test.ts's), `inReview(n)` one whose `pot_finalize`
 *          is due, `fakeChain` an RPC that lists the entries a test gives, answers each wallet's token account as usable
 *          or missing, simulates and lands every transaction (or refuses it with a program error), and counts its calls.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import {
  generateKeyPairSigner,
  getAddressDecoder,
  getAddressEncoder,
  getBase64Decoder,
  type Address,
} from "@solana/kit";
import {
  CakeState,
  ContestStage,
  Currency,
  Origin,
  PotSettleMode,
  PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
  Status,
  VoidReason,
} from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { getPotEntryEncoder } from "../../../../packages/sdk/src/idl/generated/accounts";
import type { PotAt } from "../../src/pot-chain";
import type { LandingContext } from "../../src/landing";

export const NOW = 1_800_100_000n;
export const CHAIN = { slot: 1n, epoch: 1n, unixTimestamp: NOW };
export const ZERO = "11111111111111111111111111111111" as Address;
export const MINT = key(9);

/** A valid address from a number. */
export function key(n: number): Address {
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? 7 : (n >> (8 * (i % 4))) & 255) || 1);
  return getAddressDecoder().decode(bytes);
}

/** A pot in settlement, every mark set but its entries (`over` lays on it); USDC unless `over` says SOL. */
export function pot(n: number, over: Record<string, unknown> = {}): PotAt {
  return {
    address: key(1000 + n),
    cakeAt: key(2000 + n),
    cake: { state: CakeState.Resolved } as never,
    pot: {
      ...{ status: Status.Settling, settleMode: PotSettleMode.Split, voidReason: VoidReason.None, origin: Origin.Paid },
      ...{ creator: key(3000 + n), payer: key(4000 + n), question: key(5000 + n), entryCount: 1, entriesSettled: 0 },
      ...{ joinCount: 1, joinsTallied: 1, finalAt: NOW - 100n, reviewEndsAt: NOW - 10n, entriesCloseAt: NOW - 1_000n },
      ...{ contestState: ContestStage.None, contestStageEndsAt: 0n, contestStage2Secs: 172_800, opensAt: BigInt(n) },
      ...{ sponsors: [0, 1, 2].map(() => ({ sponsor: ZERO, amount: 0n, brotPart: 0n })), seq: 1n },
      ...{ creatorPrizeLamports: 0n, creatorPrizeBrot: 0n, feeCollected: 0, prizeSettled: 1, creatorShareSettled: 1 },
      ...{ prizesSettled: 0, backstop: 0, snapshot: { share: 0n }, currency: Currency.Usdc, mint: MINT },
      ...over,
    } as never,
  };
}

/** A SOL pot in review, the window over, every join tallied: `pot_finalize` is due now. */
export const inReview = (n: number) => pot(n, { status: Status.InReview, finalAt: 0n, currency: Currency.Sol });

function rawEntry(at: Address, baker: Address) {
  const data = getPotEntryEncoder().encode({
    ...{ tag: 16, version: 1, bump: 255, answer: 0, pot: at, baker, amount: 5n, late: 0n, turbo: 0n, lateTurbo: 0n },
    ...{ voucher: 0n, lateVoucher: 0n, weighted: 5n, weightedTurbo: 0n, guess: 0n, joinCount: 1, joinsTallied: 1 },
    ...{ pass: 0, flags: 0, reserved: new Uint8Array(31) },
  });
  return {
    pubkey: baker,
    account: { owner: PROGRAM_ID, lamports: 1n, data: [getBase64Decoder().decode(data), "base64"] },
  };
}

/** A usable token account of `wallet` for `MINT` (the SPL layout: mint, owner, amount, state at 108). */
function tokenAccount(wallet: Address) {
  const data = new Uint8Array(165);
  data.set(addressBytes(MINT), 0);
  data.set(addressBytes(wallet), 32);
  data[108] = 1;
  return { owner: SPL_TOKEN_PROGRAM_ID, lamports: 1n, data: [getBase64Decoder().decode(data), "base64"] };
}
const addressBytes = (a: Address) => new Uint8Array(getAddressEncoder().encode(a));

/**
 * A fake chain: `entries` by pot, the wallets whose token account is `usable` (every other is missing), each
 * transaction simulating and landing unless `refuse` is set (a program error at its first instruction).
 */
export async function fakeChain(o: {
  entries: Map<string, Address[]>;
  usable?: Address[];
  refuse?: boolean | number;
  failList?: boolean;
}) {
  const calls: string[] = [];
  const atas = new Map<string, Address>();
  for (const wallet of o.usable ?? []) atas.set(await ataAddress(wallet, MINT), wallet);
  const answer = <T>(name: string, value: T) => ({
    send: async () => {
      calls.push(name);
      return value;
    },
  });
  const rpc = {
    getProgramAccounts: (_p: unknown, config: { filters: { memcmp?: { bytes: string } }[] }) => ({
      send: async () => {
        calls.push("getProgramAccounts");
        if (o.failList) throw new Error("node is down");
        const at = config.filters.find((f) => f.memcmp && o.entries.has(f.memcmp.bytes))?.memcmp?.bytes ?? "?";
        return (o.entries.get(at) ?? []).map((b) => rawEntry(at as Address, b));
      },
    }),
    getMultipleAccounts: (list: string[]) =>
      answer("getMultipleAccounts", {
        value: list.map((a) => (atas.has(a) ? tokenAccount(atas.get(a)!) : null)),
      }),
    simulateTransaction: () =>
      answer("simulateTransaction", {
        context: { slot: 1n },
        value: {
          err: o.refuse ? { InstructionError: [0n, { Custom: BigInt(o.refuse === true ? 1 : o.refuse) }] } : null,
          ...{ logs: [], unitsConsumed: 5_000n, innerInstructions: [] },
        },
      }),
    getLatestBlockhash: () =>
      answer("getLatestBlockhash", { value: { blockhash: ZERO, lastValidBlockHeight: 1_000n } }),
    getRecentPrioritizationFees: () => answer("getRecentPrioritizationFees", []),
    sendTransaction: () => answer("sendTransaction", "sig"),
    getSignatureStatuses: () =>
      answer("getSignatureStatuses", { value: [{ confirmationStatus: "confirmed", err: null }] }),
    getBlockHeight: () => answer("getBlockHeight", 1n),
  };
  const landing = {
    rpc: rpc as never,
    payer: await generateKeyPairSigner(),
    dryRun: false,
    fees: { floor: 0n, ceiling: 1_000n, maxLamports: 1_000n },
    batchMax: 10,
    timing: { rebroadcastMs: 0, maxWaitMs: 1_000 },
  } as unknown as LandingContext;
  return { landing, calls, count: (name: string) => calls.filter((c) => c === name).length };
}

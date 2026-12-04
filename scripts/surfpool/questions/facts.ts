/**
 * Purpose: what a run says it SENT, kept apart from what the program wrote (Sprint 56, lane qp, the fix round, red team F1 and F2): the
 *          config's rates, the opening's quote at the SOL/USD price the run itself wrote, every wallet's debit asserted at the moment it
 *          is made (a join's amount, its Turbo, its Entry and Join rents and the transaction fee; an opening's price, its rents and the
 *          fee) and the joins' stakes, which the snapshot and the fee vault's gain are then recomputed from (./expect.ts).
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import type { Address, KeyPairSigner } from "@solana/kit";
import { getAddressEncoder } from "@solana/kit";

import {
  ACCOUNT_LEN,
  chargeOpening,
  feeVaultAddress,
  feeVaultTokenAddress,
  loafTier,
  openingParams,
  SOL_USD_ACCOUNT,
  splitOpening,
  storedFormats,
  usdUnits,
  type GlobalConfig,
} from "@brot/sdk/read";
import type { Instruction } from "@solana/kit";

import { account, balance, clock, expectOk, rentFor, send, type Sent } from "../../validator/rpc";
import { readConfigOf } from "../switches-world";
import { units } from "../usdc-world";
import type { Cx } from "./campaign-flow";
import { check, say } from "./world";

const U64_MAX = (1n << 64n) - 1n;
export type Money = { sol: bigint; usdc: bigint };
export type JoinFact = {
  owner: Address;
  baker: Address;
  answer: number;
  amount: bigint;
  turbo: bigint;
  guess: bigint;
  /** The chain's Unix time right after the join landed. */
  at: bigint;
};
export type OpenFact = { owner: Address; house: boolean; quote: { paid: bigint; prize: bigint; fee: bigint } };
export type Facts = { joins: JoinFact[]; entries: Set<string>; opens: Map<Address, OpenFact>; feeBefore: Money | null };
export const newFacts = (): Facts => ({ joins: [], entries: new Set(), opens: new Map(), feeBefore: null });

/** A wallet's lamports and USDC units now. */
export async function purse(cx: Cx, who: Address): Promise<Money> {
  const { ataAddress } = await import("@brot/sdk/tx");
  return { sol: await balance(cx.w.rpc, who), usdc: await units(cx.w, await ataAddress(who, cx.w.mint)) };
}

/** Brot's fee vault: its lamports and its USDC units. */
export async function feeVaultPurse(cx: Cx): Promise<Money> {
  const sol = await balance(cx.w.rpc, await feeVaultAddress());
  return { sol, usdc: await units(cx.w, await feeVaultTokenAddress(cx.w.mint)) };
}

/** The rates the config holds (the tier of a Loaf, the creation parameters, the limits, the formats section): the run's own reading. */
export async function ratesOf(cx: Cx) {
  const config = await readConfigOf(cx.w.rpc);
  const tier = loafTier(config);
  return {
    config,
    tier,
    feeBps: config.params.feeBps,
    oneSidedFeeBps: config.params.oneSidedFeeBps,
    creatorShareBps: tier.creatorShareBps,
    houseShareBps: config.limits.houseShareBps,
    turboSurchargeBps: config.limits.turboSurchargeBps,
    turboFeeBps: config.limits.turboFeeBps,
    feeCapBps: storedFormats(config)?.feeCapBps ?? 10_000,
    reviewSecs: config.schedule.reviewMinSecs,
  };
}
export type Rates = Awaited<ReturnType<typeof ratesOf>>;

/** What an opening charges, from the config's tier and the SOL/USD account the run wrote (never from the account it creates). */
export async function quoteOf(
  cx: Cx,
  config: GlobalConfig,
  free: boolean,
): Promise<{ paid: bigint; prize: bigint; fee: bigint }> {
  if (free) return { paid: 0n, prize: 0n, fee: 0n };
  const params = openingParams(config);
  if (cx.usdc)
    return {
      paid: usdUnits(params.openingFeeUsd),
      ...pick(splitOpening(usdUnits(params.openingFeeUsd), params.openingPrizeBps)),
    };
  const solUsd = await account(cx.w.rpc, SOL_USD_ACCOUNT);
  const c = await clock(cx.w.rpc);
  const paid = chargeOpening({
    ...{ params, free: false, maxLamports: U64_MAX },
    solUsd: { address: SOL_USD_ACCOUNT, owner: solUsd!.owner, data: solUsd!.data },
    clock: { unixTimestamp: c.unixTimestamp, slot: c.slot },
  });
  return { paid: paid.paid, prize: paid.prize, fee: paid.fee };
}
const pick = (s: { prize: bigint; fee: bigint }) => ({ prize: s.prize, fee: s.fee });

/**
 * Sends `ixs` from `payer` and asserts what left its wallet, against `owes` computed by the caller from what the scenario sent
 * (not read from the accounts the instruction created): the lamports are `owes.sol` plus the transaction's fee, the units `owes.usdc`.
 */
export async function chargedSend(
  cx: Cx,
  payer: KeyPairSigner,
  ixs: Instruction[],
  owes: Money,
  label: string,
): Promise<Sent> {
  const before = await purse(cx, payer.address);
  const sent = await send(cx.w.rpc, payer, [BUDGET, ...ixs]);
  if (!sent.ok) return sent;
  if (label.endsWith("the opening")) say("cu", `${label}: ${sent.computeUnits} compute units`);
  const after = await purse(cx, payer.address);
  check(
    before.sol - after.sol === owes.sol + sent.fee && before.usdc - after.usdc === owes.usdc,
    `${label}: the wallet paid ${before.sol - after.sol - sent.fee} lamports and ${before.usdc - after.usdc} units, the scenario sent ${owes.sol} and ${owes.usdc}`,
  );
  return sent;
}

/**
 * A compute-unit limit above the default 200,000 an instruction gets: the opening's feed check decodes the feed list's hex entries until it
 * finds the id, so a feed deep in the MAINNET list (gold, the last of 63) needs more than the default (the SDK's preparation simulates and
 * sets it, A-3); the run reports each opening's units (`[cu]`).
 */
export const BUDGET: Instruction = {
  programAddress: "ComputeBudget111111111111111111111111111111" as Address,
  accounts: [],
  data: Uint8Array.of(2, ...new Uint8Array(Uint32Array.of(1_400_000).buffer)),
};

/** The rent of an account of `size` bytes, from the cluster. */
export const rent = (cx: Cx, size: number) => rentFor(cx.w.rpc, size);

/** What an opening costs besides its price: the rents of every account it creates (a token vault in USDC). */
export async function openingRents(cx: Cx, o: { pot: boolean; cake: boolean }): Promise<bigint> {
  const sizes = [
    o.pot ? 1_536 : ACCOUNT_LEN.campaign,
    0,
    ACCOUNT_LEN.questionMarker,
    ...(o.cake ? [2_048] : []),
    ...(cx.usdc ? [165] : []),
  ];
  let sum = 0n;
  for (const s of sizes) sum += await rent(cx, s);
  return sum;
}

export const sameAddress = (a: Address, b: Address) =>
  Buffer.compare(Buffer.from(getAddressEncoder().encode(a)), Buffer.from(getAddressEncoder().encode(b))) === 0;
void expectOk;

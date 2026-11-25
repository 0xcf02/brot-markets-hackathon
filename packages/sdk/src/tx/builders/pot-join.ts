/**
 * Purpose: a pot's two joins (QUESTION-FORMATS-SPEC 1.0.5 sections 4.3, 5.1, 7.1 and 7.5), built by the Codama client
 *          from the Shank IDL with every program address derived here: `pot_join` (57), one answer (or the guess, on
 *          answer 0) in SOL or USDC with optional Turbo, and `pot_voucher_join` (58), the whole voucher on one answer.
 *          The entry is `["pot_entry", pot, baker, answer]`, one per answer a wallet backs, and each join its own
 *          `["pot_join", entry, index]`. The devnet build's instructions only (read/clusters.ts).
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot's builders)
 *
 * A builder checks nothing a program rule decides (A-10). After the listed slots come the accounts the pot's lock
 * reads (`lockAccounts`: a counter Cake's counter subjects, a race's sponsored price accounts, at most four), read-only,
 * then a USDC pot's token tail.
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { getPotJoinInstruction, getPotVoucherJoinInstruction } from "../../idl/generated/instructions";
import { SOL_USD_ACCOUNT } from "../../read/constants";
import { configAddress, voucherAddress } from "../../read/pdas";
import { cakeAddress, potEntryAddress, potJoinAddress, potVaultAddress } from "../../read/pdas-questions";
import { ataAddress, campaignTail, heldToken, withAccounts, type Usdc } from "./token-tail";

const ro = (address: Address) => ({ address, role: AccountRole.READONLY });

/** What both joins name: the pot, the answer, the guards (A-9) and what the lock reads. */
export type PotJoinAsk = {
  baker: TransactionSigner;
  pot: Address;
  /** The answer joined, 0 to 7; a guess pot's entry is always answer 0. */
  answer: number;
  /** The least return, in bps of the amount, the baker accepts. */
  minReturnBps: number;
  /** The baker's total on this answer before this join: the retry guard (A-9). */
  expectedEntryTotal: bigint;
  /** The entry's `join_count` before this join (0 for the first on this answer). */
  joinIndex: number;
  /** The most Turbo surcharge the baker accepts on top; 0 or left out: no Turbo. */
  maxTurboLamports?: bigint;
  /** A guess pot's guess (F7); zero on every other pot. */
  guess?: bigint;
  /** The accounts the pot's lock reads, in the Cake's subject order. */
  lockAccounts?: readonly Address[];
  /** A USDC pot's mint (the one its token vault holds). */
  usdc?: Usdc;
};

async function joinSlots(a: PotJoinAsk) {
  const potEntry = await potEntryAddress(a.pot, a.baker.address, a.answer);
  return {
    baker: a.baker,
    config: await configAddress(),
    pot: a.pot,
    potVault: await potVaultAddress(a.pot),
    cake: await cakeAddress(a.pot),
    potEntry,
    potJoin: await potJoinAddress(potEntry, a.joinIndex),
    solUsdPrice: SOL_USD_ACCOUNT,
  };
}

/** `pot_join`: `amount` lamports (or USDC units) on `answer`, its Turbo on top from the baker's wallet. */
export async function buildPotJoin(a: PotJoinAsk & { amount: bigint }): Promise<Instruction> {
  const ix = getPotJoinInstruction({
    ...(await joinSlots(a)),
    answer: a.answer,
    amount: a.amount,
    minReturnBps: a.minReturnBps,
    expectedEntryTotal: a.expectedEntryTotal,
    maxTurboLamports: a.maxTurboLamports ?? 0n,
    guess: a.guess ?? 0n,
  });
  const lock = (a.lockAccounts ?? []).map(ro);
  const tail = a.usdc ? await campaignTail(a.usdc, a.pot, [await ataAddress(a.baker.address, a.usdc.mint)]) : [];
  return withAccounts(ix, [...lock, ...tail]);
}

/**
 * `pot_voucher_join`: the voucher's baker spends voucher `nonce` whole on one answer; `loader` is the voucher's stored
 * `loaded_by`, which gets its rent back. The Turbo is paid from the baker's own money.
 */
export async function buildPotVoucherJoin(a: PotJoinAsk & { nonce: bigint; loader: Address }): Promise<Instruction> {
  const voucher = await voucherAddress(a.baker.address, a.nonce);
  const ix = getPotVoucherJoinInstruction({
    ...(await joinSlots(a)),
    voucher,
    loader: a.loader,
    answer: a.answer,
    minReturnBps: a.minReturnBps,
    expectedEntryTotal: a.expectedEntryTotal,
    maxTurboLamports: a.maxTurboLamports ?? 0n,
    guess: a.guess ?? 0n,
  });
  const lock = (a.lockAccounts ?? []).map(ro);
  const own = a.usdc ? [await ataAddress(a.baker.address, a.usdc.mint), await heldToken(voucher)] : [];
  const tail = a.usdc ? await campaignTail(a.usdc, a.pot, own) : [];
  return withAccounts(ix, [...lock, ...tail]);
}

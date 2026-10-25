/**
 * Purpose: a program's weekly batch (Sprint 31), generalized from the referral's (services/indexer/src/referral/
 *          batch.ts): what each wallet is owed (earned.ts), each line sorted into one of three: held for a person when it
 *          can never be credited (credit.ts's static guard, or the injected `CreditCheck`'s simulation; for a voucher,
 *          a voucher account already at its nonce), carried when a transfer would leave the wallet below the
 *          rent-exempt minimum for its size (read from the RPC at `finalized`, never a constant), sent otherwise. And the
 *          weekly funding (Ronaldo, 2026-10-25): what the payer needs (the lines, a network fee each, a voucher's rent
 *          each, its own minimum), the reserve that is not the lines, and what the multisig is asked to send it under
 *          `brot-funding:<program>:<batch>`: only what the payer lacks, never more. No batch while another is open. It
 *          plans; it never signs, and it holds back no line for a cap (§9.4).
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import { address, getBase64Encoder } from "@solana/kit";
import { ACCOUNT_LEN, rentExemptMinimum, voucherAddress, type SolanaRpc } from "@brot/sdk/read";

import { staticRefusal, type CreditCheck } from "../../../indexer/src/referral/credit";
import type { Store } from "../store";
import type { EarnedFile } from "./earned";
import { owedOf } from "./earned";
import { lastNonce, ledgerMark, nextBatch, openBatch } from "./ledger";
import { fundingMemoOf, type PayoutProgram } from "./programs";

/** The network fee of one line: one signature, no priority fee. */
export const FEE_PER_LINE = 5_000n;

export type Line = {
  idx: number;
  wallet: string;
  amount: bigint;
  earned: bigint;
  paidBefore: bigint;
  components: Record<string, string>;
  balance: bigint;
  rentMin: bigint;
  /** A voucher line's nonce and account (`["voucher", baker, nonce]`); null for a transfer. */
  nonce: bigint | null;
  voucher: string | null;
};
export type Held = Line & { reason: string };
export type Funding = { memo: string; total: bigint; reserve: bigint; balance: bigint; requested: bigint };
export type Plan = {
  program: PayoutProgram;
  batch: number;
  payer: string;
  genesis: string;
  statement: string;
  asOfSlot: string;
  rentMin: bigint;
  send: Line[];
  carried: Line[];
  held: Held[];
  checked: boolean;
  total: bigint;
  /** What the payer needs: the lines, their fees, the vouchers' rent and its own minimum. */
  needed: bigint;
  funding: Funding;
  mark: string;
};

/** A batch that must not be prepared, with the reason. */
export class BatchRefused extends Error {
  override name = "BatchRefused";
}

type Account = { lamports: bigint; size: number; executable: boolean } | null;

async function accountsOf(rpc: SolanaRpc, wallets: readonly string[], timeoutMs: number) {
  const out = new Map<string, Account>();
  for (let i = 0; i < wallets.length; i += 100) {
    const slice = wallets.slice(i, i + 100);
    const { value } = await rpc
      .getMultipleAccounts(
        slice.map((a) => address(a)),
        { encoding: "base64", commitment: "finalized" },
      )
      .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
    value.forEach((a, j) => {
      const size = a ? getBase64Encoder().encode(a.data[0]).length : 0;
      out.set(slice[j], a ? { lamports: BigInt(a.lamports), size, executable: a.executable } : null);
    });
  }
  return out;
}

const sum = (lines: readonly Line[]) => lines.reduce((t, l) => t + l.amount, 0n);

export async function planBatch(
  rpc: SolanaRpc,
  ledger: Store,
  program: PayoutProgram,
  earned: EarnedFile,
  payer: string,
  options: { timeoutMs?: number; canCredit?: CreditCheck } = {},
): Promise<Plan> {
  const open = openBatch(ledger);
  if (open !== null) throw new BatchRefused(`batch ${open} is still open: record what landed, or cancel it`);
  const timeoutMs = options.timeoutMs ?? 20_000;
  const voucher = program.kind === "voucher";
  const mark = ledgerMark(ledger);
  const owed = owedOf(ledger, earned);
  const nonces = new Map(owed.map((o) => [o.wallet, lastNonce(ledger, o.wallet) + 1n]));
  const pdas = voucher
    ? await Promise.all(owed.map((o) => voucherAddress(address(o.wallet), nonces.get(o.wallet)!)))
    : [];
  const accounts = await accountsOf(rpc, [payer, ...owed.map((o) => o.wallet), ...pdas], timeoutMs);
  const genesis = await rpc.getGenesisHash().send({ abortSignal: AbortSignal.timeout(timeoutMs) });
  const rents = new Map<number, bigint>();
  const rentFor = async (size: number) =>
    rents.get(size) ?? rents.set(size, await rentExemptMinimum(rpc, size)).get(size)!;
  const rentMin = await rentFor(0);
  const voucherRent = voucher ? await rentFor(ACCOUNT_LEN.voucher) : 0n;
  const [send, carried, held]: [Line[], Line[], Held[]] = [[], [], []];
  for (const [i, o] of owed.entries()) {
    const account = accounts.get(o.wallet) ?? null;
    const balance = account?.lamports ?? 0n;
    const line: Line = {
      ...o,
      idx: 0,
      balance,
      rentMin: await rentFor(account?.size ?? 0),
      nonce: null,
      voucher: null,
    };
    if (voucher) Object.assign(line, { nonce: nonces.get(o.wallet)!, voucher: pdas[i], rentMin: voucherRent });
    const refusal = staticRefusal(o.wallet, account, payer);
    if (refusal !== null) held.push({ ...line, reason: refusal });
    else if (voucher && accounts.get(pdas[i]) !== null)
      held.push({ ...line, reason: `a voucher account already exists at nonce ${line.nonce}` });
    else if (!voucher && balance + o.amount < line.rentMin) carried.push(line);
    else send.push(line);
  }
  const payerBalance = accounts.get(payer)?.lamports ?? 0n;
  const neededFor = (lines: readonly Line[]) =>
    sum(lines) + (FEE_PER_LINE + voucherRent) * BigInt(lines.length) + rentMin;
  const checked = !voucher && options.canCredit !== undefined && send.length > 0 && payerBalance >= neededFor(send);
  const refused = checked ? await options.canCredit!(send) : new Map<string, string>();
  const credited = send.filter((l) => !refused.has(l.wallet));
  held.push(...send.filter((l) => refused.has(l.wallet)).map((l) => ({ ...l, reason: refused.get(l.wallet)! })));
  [...credited, ...carried, ...held].forEach((line, i) => (line.idx = i + 1));
  const batch = nextBatch(ledger);
  const [total, needed] = [sum(credited), credited.length > 0 ? neededFor(credited) : 0n];
  const lacking = needed > payerBalance ? needed - payerBalance : 0n;
  const funding = { memo: fundingMemoOf(program, batch), total, reserve: needed - total, balance: payerBalance };
  return {
    ...{ program, batch, payer, genesis, statement: earned.statement, asOfSlot: earned.as_of_slot, rentMin },
    ...{ send: credited, carried, held, checked, total, needed, mark },
    funding: { ...funding, reserve: needed > total ? needed - total : 0n, requested: lacking },
  };
}

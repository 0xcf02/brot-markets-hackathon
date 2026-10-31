/**
 * Purpose: the USDC transactions of the indexer's no-cluster tests (Sprint 37, lane s37a): a fake transaction's token
 *          transfers (the SPL Token program's `TransferChecked`, written into the instruction that emitted its events,
 *          as the program's CPIs are), a recipient's ATA and escrow derived apart from the indexer's own code, and the
 *          USDC events (40 `PayoutReserved`, 41 `TokenFeesSwept`, 42 `EscrowReleased`, a co-creator's
 *          `CreatorShareSettled`) as `FakeEvent`s for fake-chain.ts's `txOf`.
 * Version: 0.1.0
 * Sprint:  37 (lane s37a)
 */
import { getAddressEncoder, getBase58Decoder, getProgramDerivedAddress, type Address } from "@solana/kit";
import { PROGRAM_ID, ReserveSource, type RpcTransaction } from "@brot/sdk/read";

import type { FakeEvent } from "./fake-chain";

export const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const key = (a: string) => getAddressEncoder().encode(a as Address);
const pda = async (program: string, seeds: Parameters<typeof getProgramDerivedAddress>[0]["seeds"]) =>
  (await getProgramDerivedAddress({ programAddress: program as Address, seeds }))[0] as string;

export const ataOf = (owner: string, mint: string) => pda(ATA_PROGRAM, [key(owner), key(TOKEN), key(mint)]);
export const escrowOf = (source: string, recipient: string, mint: string) =>
  pda(PROGRAM_ID, ["escrow", key(source), key(recipient), key(mint)]);
export const vaultTokenOf = (holder: string) => pda(PROGRAM_ID, ["vault_token", key(holder)]);

export type FakeTransfer = { source: string; mint: string; destination: string; amount: bigint };

/** `tx` with `transfers` as `TransferChecked` inner instructions of its first instruction, before its events (the
 *  program pays, then emits). */
export function withTransfers(tx: RpcTransaction, transfers: readonly FakeTransfer[]): RpcTransaction {
  const keys = [...tx.transaction.message.accountKeys];
  const index = (a: string) => (keys.includes(a) ? keys.indexOf(a) : keys.push(a) - 1);
  const instructions = transfers.map((t) => {
    const data = new Uint8Array(10);
    data[0] = 12;
    new DataView(data.buffer).setBigUint64(1, t.amount, true);
    data[9] = 6;
    const accounts = [index(t.source), index(t.mint), index(t.destination), index(t.source)];
    return { programIdIndex: index(TOKEN), accounts, data: getBase58Decoder().decode(data) };
  });
  const [first, ...rest] = tx.meta!.innerInstructions!;
  const group = { index: first!.index, instructions: [...instructions, ...first!.instructions] };
  return {
    ...tx,
    transaction: { ...tx.transaction, message: { accountKeys: keys } },
    meta: { ...tx.meta!, innerInstructions: [group, ...rest] },
  };
}

const ZERO = "11111111111111111111111111111111";

export const payoutReserved = (
  campaign: string,
  seq: bigint,
  recipient: string,
  tokenAccount: string,
  amount: bigint,
  source = ReserveSource.Entry,
): FakeEvent => ({
  name: "PayoutReserved",
  data: { campaign, seq, source, recipient, tokenAccount, amount, coCreator: ZERO, coCreatorAmount: 0n },
});

export const shareSettled = (
  campaign: string,
  seq: bigint,
  creator: string,
  amount: bigint,
  coCreator: string,
  coCreatorAmount: bigint,
): FakeEvent => ({
  name: "CreatorShareSettled",
  data: { campaign, seq, creator, amount, fromPot: amount + coCreatorAmount, fromFee: 0n, coCreator, coCreatorAmount },
});

export const escrowReleased = (
  escrow: string,
  source: string,
  recipient: string,
  tokenAccount: string,
  mint: string,
  amount: bigint,
): FakeEvent => ({
  name: "EscrowReleased",
  data: { escrow, source, recipient, tokenAccount, mint, amount, rentReturned: 2_039_280n },
});

export const tokenFeesSwept = (
  mint: string,
  feeRecipient: string,
  tokenAccount: string,
  amount: bigint,
): FakeEvent => ({
  name: "TokenFeesSwept",
  data: { mint, feeRecipient, tokenAccount, amount },
});

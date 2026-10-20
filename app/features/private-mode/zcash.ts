/**
 * Purpose: the anonymous mode's Zcash exit on Solana's side (Privacy Week, 2026-10-20): the campaign wallet, funded
 *          through Cloak, sends its whole mainnet balance to the deposit address 1Click quoted (one-click.ts), and
 *          1Click pays ZEC to the baker's shielded address. The wallet ends at zero, since a system account may hold
 *          nothing but never less than rent. Confirmation is polled over HTTP: no websocket for the CSP to allow.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";

import { CLOAK_RPC_URL } from "./cloak";
import { campaignWalletSeed } from "./keys";

/** A small priority fee, so the transfer lands when mainnet is busy: 100 lamports at this limit. */
const COMPUTE_UNITS = 1_000;
const MICROLAMPORTS_PER_UNIT = 100_000;
const POLL_MS = 1_500;

const connection = () => new Connection(CLOAK_RPC_URL, "confirmed");
const keypairOf = async (master: Uint8Array, index: number) =>
  Keypair.fromSeed(await campaignWalletSeed(master, index));

function transferMessage(from: Keypair, to: PublicKey, lamports: bigint, blockhash: string) {
  return new TransactionMessage({
    payerKey: from.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE_UNITS }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: MICROLAMPORTS_PER_UNIT }),
      SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports }),
    ],
  }).compileToV0Message();
}

/** The campaign wallet's balance less the transfer's own fee: what it can send and end at zero. */
async function sendable(rpc: Connection, from: Keypair) {
  const [balance, { blockhash, lastValidBlockHeight }] = await Promise.all([
    rpc.getBalance(from.publicKey),
    rpc.getLatestBlockhash(),
  ]);
  const { value: fee } = await rpc.getFeeForMessage(transferMessage(from, from.publicKey, 1n, blockhash));
  if (fee === null) throw new Error("The RPC could not price the transfer; try again");
  const amount = BigInt(balance) - BigInt(fee);
  return { amount: amount > 0n ? amount : 0n, blockhash, lastValidBlockHeight };
}

export async function zcashExitAmount(master: Uint8Array, index: number): Promise<bigint> {
  return (await sendable(connection(), await keypairOf(master, index))).amount;
}

/** Sends exactly `lamports` (the quoted amount) to 1Click's deposit address, and waits until it is confirmed. */
export async function sendToDeposit(master: Uint8Array, index: number, depositAddress: string, lamports: bigint) {
  const rpc = connection();
  const from = await keypairOf(master, index);
  const { amount, blockhash, lastValidBlockHeight } = await sendable(rpc, from);
  if (amount !== lamports) throw new Error("The campaign wallet's balance changed since the quote: get a new quote");
  const tx = new VersionedTransaction(transferMessage(from, new PublicKey(depositAddress), lamports, blockhash));
  tx.sign([from]);
  const signature = await rpc.sendRawTransaction(tx.serialize(), { maxRetries: 5 });
  for (;;) {
    const { value } = await rpc.getSignatureStatuses([signature]);
    const status = value[0];
    if (status?.err) throw new Error(`The transfer failed on-chain: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return signature;
    if ((await rpc.getBlockHeight()) > lastValidBlockHeight) {
      throw new Error("The transfer expired before it landed; nothing was sent. Try again");
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

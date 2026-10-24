/**
 * Purpose: Cloak for the anonymous mode, without React: the main wallet shields SOL into Cloak's SOL pool and Cloak
 *          pays it out to the campaign wallet, so nothing on-chain links the two; a campaign wallet leaves the same
 *          way, to any address. Notes are found again from the session alone (the Note Index), so a closed tab never
 *          strands one. The SDK (about 2 MB, plus Cloak's circuits) is imported on demand, only from /private.
 *          Cloak runs on mainnet only: NEXT_PUBLIC_CLOAK_RPC_URL names a mainnet RPC whatever the site's cluster.
 * Version: 0.1.0
 * Sprint:  Privacy Week (Superteam Brasil), outside the roadmap
 */
import type { LegacyWalletAdapter, Utxo } from "@cloak.dev/sdk";

import { campaignWalletSeed, noteSpendKey } from "./keys";

/**
 * PublicNode's free mainnet RPC, chosen by Ronaldo on 2026-10-20: Solana's own public RPC answers 403 to any request
 * carrying an Origin header, which is every browser's.
 */
export const CLOAK_RPC_URL = process.env.NEXT_PUBLIC_CLOAK_RPC_URL ?? "https://solana-rpc.publicnode.com";
/** What a campaign wallet keeps back when it leaves through Cloak: the deposit's network fee and its accounts. */
export const EXIT_RESERVE_LAMPORTS = 3_000_000n;

/** The main wallet as the wallet adapter gives it: its key, and a transaction and a message signer. */
export type MainWallet = LegacyWalletAdapter;

const load = () => import("@cloak.dev/sdk");

async function context(master: Uint8Array, scope: "main" | number) {
  const sdk = await load();
  const owner = await sdk.deriveUtxoKeypairFromSpendKey(await noteSpendKey(master, scope));
  return {
    sdk,
    owner,
    nk: sdk.getNkFromUtxoPrivateKey(owner.privateKey),
    connection: sdk.createCloakRpc(CLOAK_RPC_URL),
    programId: sdk.CLOAK_PROGRAM_ID,
    relayUrl: sdk.CLOAK_PRODUCTION_RELAY_URL,
  };
}

function walletSigner(sdk: Awaited<ReturnType<typeof load>>, wallet: MainWallet) {
  if (!wallet.publicKey || !wallet.signTransaction || !wallet.signMessage) {
    throw new Error("This wallet cannot sign messages, which Cloak needs to register its viewing key");
  }
  return { signer: sdk.signerFromWalletAdapter(wallet), signMessage: wallet.signMessage };
}

/** A mainnet balance, in lamports, read through the Cloak RPC. */
export async function mainnetBalance(address: string): Promise<bigint> {
  const sdk = await load();
  const { value } = await sdk.createCloakRpc(CLOAK_RPC_URL).getBalance(sdk.address(address)).send();
  return BigInt(value);
}

/** The main wallet shields `lamports` into Cloak's SOL pool: one transaction and one message to sign. */
export async function shieldFromMain(master: Uint8Array, wallet: MainWallet, lamports: bigint) {
  const { sdk, owner, nk, connection, programId, relayUrl } = await context(master, "main");
  const { signer, signMessage } = walletSigner(sdk, wallet);
  const mint = sdk.NATIVE_SOL_MINT;
  const { utxo, noteSalt } = await sdk.createRecoverableDepositUtxo({
    amount: lamports,
    viewingKeyNk: nk,
    ownerUtxoKeypair: owner,
    mintAddress: mint,
  });
  const result = await sdk.transact(
    {
      inputUtxos: [await sdk.createZeroUtxo(mint)],
      outputUtxos: [utxo],
      externalAmount: lamports,
      depositor: signer.address,
    },
    {
      connection,
      programId,
      relayUrl,
      signer,
      signMessage,
      depositorPublicKey: signer.address,
      walletPublicKey: signer.address,
      chainNoteViewingKeyNk: nk,
      chainNoteSalt: noteSalt,
      ownerUtxoKeypair: owner,
    },
  );
  return { signature: result.signature, note: result.outputUtxos[0] as Utxo };
}

/** The main wallet's notes still in the pool, from the Note Index (one RPC request; nothing of the wallet sent). */
export async function notesOfMain(master: Uint8Array): Promise<Utxo[]> {
  const { sdk, owner, nk, connection, programId, relayUrl } = await context(master, "main");
  const found = await sdk.recoverNotesFromIndex({
    relayUrl,
    connection,
    programId,
    poolMints: [sdk.NATIVE_SOL_MINT],
    viewingKeyNk: nk,
    ownerUtxoKeypair: owner,
  });
  return found.notes.map((n) => n.utxo);
}

/** One note of the main wallet paid out to `recipient`; the main wallet authenticates the request (one message). */
export async function payOutFromMain(master: Uint8Array, wallet: MainWallet, note: Utxo, recipient: string) {
  const { sdk, owner, nk, connection, programId, relayUrl } = await context(master, "main");
  const { signer, signMessage } = walletSigner(sdk, wallet);
  const out = await sdk.fullWithdraw([note], sdk.address(recipient), {
    connection,
    programId,
    relayUrl,
    signMessage,
    walletPublicKey: signer.address,
    chainNoteViewingKeyNk: nk,
    ownerUtxoKeypair: owner,
  });
  return out.signature;
}

/**
 * The campaign wallet `index` leaves through Cloak: it shields its mainnet balance less EXIT_RESERVE_LAMPORTS and
 * Cloak pays it out to `destination`. It signs in the page, with no prompt: the session holds its key.
 */
export async function exitCampaignWallet(master: Uint8Array, index: number, destination: string) {
  const { sdk, owner, nk, connection, programId, relayUrl } = await context(master, index);
  const signer = await sdk.signerFromSecretKey(await campaignWalletSeed(master, index));
  const balance = await mainnetBalance(signer.address);
  const amount = balance - EXIT_RESERVE_LAMPORTS;
  if (amount < BigInt(sdk.MIN_DEPOSIT_LAMPORTS) || !sdk.isWithdrawAmountSufficient(amount)) {
    throw new Error("The campaign wallet holds too little on mainnet to leave through Cloak");
  }
  const mint = sdk.NATIVE_SOL_MINT;
  const { utxo, noteSalt } = await sdk.createRecoverableDepositUtxo({
    amount,
    viewingKeyNk: nk,
    ownerUtxoKeypair: owner,
    mintAddress: mint,
  });
  const base = {
    connection,
    programId,
    relayUrl,
    depositorKeypair: signer,
    chainNoteViewingKeyNk: nk,
    ownerUtxoKeypair: owner,
  };
  const deposited = await sdk.transact(
    {
      inputUtxos: [await sdk.createZeroUtxo(mint)],
      outputUtxos: [utxo],
      externalAmount: amount,
      depositor: signer.address,
    },
    { ...base, chainNoteSalt: noteSalt },
  );
  const out = await sdk.fullWithdraw([deposited.outputUtxos[0]], sdk.address(destination), {
    ...base,
    walletPublicKey: signer.address,
    cachedMerkleTree: deposited.merkleTree,
  });
  return { deposit: deposited.signature, payout: out.signature, amount };
}

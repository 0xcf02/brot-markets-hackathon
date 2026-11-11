/**
 * Purpose: the creator's side of a co-created opening, without React (path B; Sprint 37b): its co-signing nonce read;
 *          the act that creates it, renews it (so every opening prepared on it before can no longer be signed) or
 *          closes it, each through the site's A-3 sheet (the SDK's builders, the summary of the bytes, the simulation);
 *          and the opening prepared on that nonce with the co-creator in its slot, for the creator's wallet to sign
 *          first. Nothing here keeps anything about either wallet.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
import {
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  type Address,
  type Instruction,
} from "@solana/kit";
import { assertDeploy, fetchRaw, rentExemptMinimum, type FeedCluster, type SolanaRpc } from "@brot/sdk/read";
import {
  buildNonceAdvance,
  buildNonceCreate,
  buildNonceWithdraw,
  cosignNonceAddress,
  decodeNonce,
  NONCE_ACCOUNT_LEN,
  prepareOpenCampaign,
  simulate,
  summarizeMessage,
  type NonceState,
  type OpeningChoice,
  type PreparedOpening,
} from "@brot/sdk/tx";

import { actOf, type PreparedAct } from "@/features/act/site-act";

export type CoNonce = { account: Address; state: NonceState | null; lamports: bigint };

/** The creator's co-signing nonce as it stands: `state` null while it does not exist. */
export async function readCoNonce(rpc: SolanaRpc, creator: string): Promise<CoNonce> {
  const account = await cosignNonceAddress(address(creator));
  const raw = await fetchRaw(rpc, account);
  const balance = raw ? (await rpc.getBalance(account, { commitment: "confirmed" }).send()).value : 0n;
  return { account, state: decodeNonce(raw), lamports: BigInt(balance) };
}

/** What the nonce act does: create the account, renew it, or close it with its rent back. */
export type NonceAct = "create" | "advance" | "close";

/** The nonce act for `wallet` in the site's sheet: built by the SDK, summarised from its bytes, simulated. */
export async function prepareNonceAct(a: {
  rpc: SolanaRpc;
  wallet: string;
  act: NonceAct;
  deploySlot: bigint | null | undefined;
}): Promise<PreparedAct> {
  if (a.deploySlot === null) throw new Error("this build of the site names no program deploy: it never signs");
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const creator = createNoopSigner(address(a.wallet));
  const rent = await rentExemptMinimum(a.rpc, NONCE_ACCOUNT_LEN);
  const nonce = a.act === "close" ? await readCoNonce(a.rpc, a.wallet) : null;
  const ixs: Instruction[] =
    a.act === "create"
      ? await buildNonceCreate({ creator, rent })
      : a.act === "advance"
        ? [await buildNonceAdvance({ creator })]
        : [await buildNonceWithdraw({ creator, lamports: nonce?.lamports ?? 0n })];
  const { value } = await a.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(creator, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(value, m),
    (m) => appendTransactionMessageInstructions(ixs, m),
  );
  const messageBytes = new Uint8Array(compileTransaction(message).messageBytes);
  // The nonce's acts, alone in their message: the one path that asks the summary to trust them (red team 2).
  const summary = summarizeMessage(messageBytes, { signer: creator.address, allow: "nonce" });
  const simulation = await simulate(a.rpc, message);
  return actOf({
    summary,
    simulation,
    messageBytes,
    most: summary.lamportsAtMost + summary.networkFeeAtMost,
    rents: a.act === "create" ? rent : 0n,
    deploySlot: a.deploySlot,
    lastValidBlockHeight: value.lastValidBlockHeight,
  });
}

/**
 * The opening on the creator's nonce, the co-creator in its slot (signed later by its own wallet): the SDK's A-3, with
 * the nonce's current value as the lifetime, so the bytes outlive a blockhash while they travel to the co-creator.
 */
export async function prepareCoOpening(a: {
  rpc: SolanaRpc;
  creator: string;
  choice: OpeningChoice;
  id: bigint;
  deploySlot: bigint | null | undefined;
  marginBps: number;
  feeds: FeedCluster;
}): Promise<PreparedOpening> {
  const nonce = await readCoNonce(a.rpc, a.creator);
  if (!nonce.state || nonce.state.authority !== a.creator) throw new Error("the co-signing nonce is not ready");
  return prepareOpenCampaign({
    rpc: a.rpc,
    creator: createNoopSigner(address(a.creator)),
    choice: a.choice,
    id: a.id,
    marginBps: a.marginBps,
    build: { feeds: a.feeds },
    deploySlot: a.deploySlot,
    nonce: { account: nonce.account, value: nonce.state.value },
  });
}

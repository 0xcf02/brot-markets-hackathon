/**
 * Purpose: A-3 for the site's acts that have no preparation of their own in the SDK (Sprint 34): a creator's cancel,
 *          an opening with a Levain credit, a join paid with a voucher. Without React and without any key: the program
 *          deploy this bundle was built for is checked first (A-8; a build that knows none never signs), the inputs
 *          are checked by the caller in the program's words, the instruction comes from the SDK's own builder with
 *          the connected wallet as a signer that cannot sign, the summary is read from the very bytes the wallet will
 *          sign (`summarizeMessage`, trusted only for this program's instructions), and the message is simulated on
 *          the cluster now. `ok` only when the summary is trusted and the simulation passes; the wallet then signs
 *          exactly those bytes (`walletTransactionOf`). The site never holds a key and never sends but through it.
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { address, compileTransaction, createNoopSigner, type Instruction, type TransactionSigner } from "@solana/kit";
import { VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import {
  assertDeploy,
  BROT_ERROR_CODES,
  errorMessage,
  type BrotErrorName,
  type Campaign,
  type SolanaRpc,
} from "@brot/sdk/read";
import { messageFor, simulate, summarizeMessage, type MessageSummary, type Simulation } from "@brot/sdk/tx";

export type PreparedAct = {
  ok: boolean;
  /** The summary's lines, read from the bytes the wallet signs. */
  lines: readonly string[];
  trusted: boolean;
  /** What the act can take from the wallet at most, the network fee included (rents apart). */
  lamportsAtMost: bigint;
  networkFee: bigint;
  simulation: { ok: boolean; error: string | null; errorName: string | null };
  messageBytes: Uint8Array;
};

/** A-8 never signs blind: the site's build names no deploy. */
export class NoDeployKnown extends Error {
  override name = "NoDeployKnown";
}

const errorOf = (s: Simulation): string | null =>
  s.ok
    ? null
    : (s.errorMessage ?? s.errorName ?? JSON.stringify(s.err, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

/**
 * `build` makes the instruction for `wallet` (a signer that cannot sign); `campaign`, when the act is on one, lets the
 * summary name it in words. `deploySlot` is the deploy this bundle was built for (`BUILT_FOR`).
 */
export async function prepareSiteAct(a: {
  rpc: SolanaRpc;
  wallet: string;
  /** `BUILT_FOR`: `null` never signs; left out (`undefined`, the SDK's convention), nothing is checked (tests). */
  deploySlot: bigint | null | undefined;
  build: (signer: TransactionSigner) => Promise<Instruction>;
  campaign?: { address: string; account: Campaign };
}): Promise<PreparedAct> {
  if (a.deploySlot === null) throw new NoDeployKnown("this build of the site names no program deploy: it never signs");
  if (a.deploySlot !== undefined) await assertDeploy(a.rpc, a.deploySlot);
  const signer = createNoopSigner(address(a.wallet));
  const ix = await a.build(signer);
  const message = await messageFor(a.rpc, signer, ix);
  const messageBytes = new Uint8Array(compileTransaction(message).messageBytes);
  const context = a.campaign ? { campaigns: new Map([[a.campaign.address, a.campaign.account]]) } : {};
  const summary = summarizeMessage(messageBytes, { signer: signer.address, context });
  const simulation = await simulate(a.rpc, message);
  return {
    ok: summary.trusted && simulation.ok,
    lines: summary.lines,
    trusted: summary.trusted,
    lamportsAtMost: summary.lamportsAtMost + summary.networkFeeAtMost,
    networkFee: summary.networkFeeAtMost,
    simulation: { ok: simulation.ok, error: errorOf(simulation), errorName: simulation.ok ? null : simulation.errorName },
    messageBytes,
  };
}

/**
 * An SDK preparation of its own (an added prize's `prepareSponsorPrize`) in the sheet's shape: its summary, its
 * simulation and its bytes; `most` is its debit at most (the payment's bound, the rent and the network fee).
 */
export function actOf(p: {
  summary: MessageSummary;
  simulation: Simulation;
  messageBytes: Uint8Array;
  most: bigint;
}): PreparedAct {
  return {
    ok: p.summary.trusted && p.simulation.ok,
    lines: p.summary.lines,
    trusted: p.summary.trusted,
    lamportsAtMost: p.most,
    networkFee: p.summary.networkFeeAtMost,
    simulation: { ok: p.simulation.ok, error: errorOf(p.simulation), errorName: p.simulation.errorName },
    messageBytes: new Uint8Array(p.messageBytes),
  };
}

/** A refusal named as the program names it, in the IDL's message (`BrotErrorName` → its words). */
export const refusalWords = (name: BrotErrorName): string => errorMessage(BROT_ERROR_CODES[name]) ?? name;

/** The transaction the wallet receives: exactly the bytes the summary read, still unsigned. */
export const walletTransactionOf = (ready: Pick<PreparedAct, "messageBytes">): VersionedTransaction =>
  new VersionedTransaction(VersionedMessage.deserialize(ready.messageBytes));

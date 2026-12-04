/**
 * Purpose: an on-chain act of the team panel prepared the A-3 way (Sprint 33), without React and without any key: the
 *          instruction the SDK's own builder made, the message it is signed in (the signer paying, the cluster's latest
 *          blockhash), the deterministic summary read from the very bytes the wallet will sign (`summarizeMessage`,
 *          trusted only for this program's instructions), and a simulation of it on the cluster now; `ok` only when
 *          the summary is trusted and the simulation passes. The wallet then signs those bytes (`walletTransaction`).
 *          For an act the multisig votes on (the admin's setters and, on mainnet, every credits grant and removal),
 *          `proposalOf` gives the instruction in the shape a multisig's transaction builder imports (program,
 *          accounts with their signer and writable flags, data in base64 and base58), simulated with the authority as
 *          a signer that cannot sign, never signed or sent here. No new dependency: the Squads app is fed this JSON.
 *          Since the fix round a proposal carries the summary of its own message's bytes and its data's SHA-256 too.
 *          Train fix round (D-1): both summaries are told the site's cluster (`SITE_CLUSTER`), as the four role
 *          instructions' accounts differ by build (the devnet build requires `LedgerRules`, the mainnet one has none).
 * Version: 0.2.1 (Sprint 55 train fix: the summary told the cluster; 0.2.0, the fix round: no proposal voted blind)
 * Sprint:  33 (the team panel for v5)
 */
import { address, compileTransaction, createNoopSigner, type Address, type Instruction } from "@solana/kit";
import { VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import type { Cluster, SolanaRpc } from "@brot/sdk/read";
import { messageFor, simulate, summarizeMessage, type ReadyMessage, type Simulation } from "@brot/sdk/tx";

import { SITE_CLUSTER } from "@/lib/config";

import { describe, type Prepared as ProposalShape } from "../wallets/proposal";

export type PreparedAct = {
  ok: boolean;
  signer: Address;
  lines: readonly string[];
  simulation: { ok: boolean; error: string | null; logs: readonly string[] };
  messageBytes: Uint8Array;
};
export type PreparedProposal = {
  authority: Address;
  instruction: ProposalShape["instruction"];
  /** The summary of the very message the proposal's instruction runs in, read from its bytes (the fix round). */
  lines: readonly string[];
  trusted: boolean;
  /** The SHA-256 of the instruction's data, in hex: what a voter compares with Squads' view of it. */
  dataSha256: string;
  simulation: PreparedAct["simulation"];
};

const errorOf = (s: Simulation) =>
  s.ok
    ? null
    : (s.errorMessage ?? s.errorName ?? JSON.stringify(s.err, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

/** `ix`, built with `signer` as a no-op signer, in its message: summarized from its bytes and simulated. */
export async function prepareAct(
  rpc: SolanaRpc,
  ix: Instruction,
  signer: string,
  cluster: Cluster = SITE_CLUSTER,
): Promise<PreparedAct> {
  const payer = createNoopSigner(address(signer));
  const message = await messageFor(rpc, payer, ix);
  const messageBytes = new Uint8Array(compileTransaction(message).messageBytes);
  const summary = summarizeMessage(messageBytes, { signer: payer.address, context: { cluster } });
  const simulation = await simulate(rpc, message);
  const sim = { ok: simulation.ok, error: errorOf(simulation), logs: simulation.logs };
  return {
    ok: summary.trusted && simulation.ok,
    signer: payer.address,
    lines: summary.lines,
    simulation: sim,
    messageBytes,
  };
}

/** The transaction the wallet receives: exactly the bytes the summary read, still unsigned. */
export const walletTransaction = (ready: PreparedAct): VersionedTransaction =>
  new VersionedTransaction(VersionedMessage.deserialize(ready.messageBytes));

/** The SHA-256 of `bytes`, in hex. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * What a voter reads of a proposal, all from one message (the fix round: no proposal is voted blind): the instruction
 * as JSON, the summary of the message's own bytes with `authority` paying, and the SHA-256 of the instruction's data.
 */
export async function describeProposal(
  ix: Instruction,
  message: ReadyMessage,
  authority: Address,
  cluster: Cluster = SITE_CLUSTER,
) {
  const bytes = new Uint8Array(compileTransaction(message).messageBytes);
  const summary = summarizeMessage(bytes, { signer: authority, context: { cluster } });
  return {
    instruction: describe(ix),
    lines: summary.lines,
    trusted: summary.trusted,
    dataSha256: await sha256Hex(new Uint8Array(ix.data ?? new Uint8Array())),
  };
}

/** `ix` for the multisig: its instruction as a transaction builder imports it, summarized and simulated. */
export async function proposalOf(
  rpc: SolanaRpc,
  ix: Instruction,
  authority: string,
  cluster: Cluster = SITE_CLUSTER,
): Promise<PreparedProposal> {
  const signer = createNoopSigner(address(authority));
  const message = await messageFor(rpc, signer, ix);
  const simulation = await simulate(rpc, message);
  return {
    authority: signer.address,
    ...(await describeProposal(ix, message, signer.address, cluster)),
    simulation: { ok: simulation.ok, error: errorOf(simulation), logs: simulation.logs },
  };
}

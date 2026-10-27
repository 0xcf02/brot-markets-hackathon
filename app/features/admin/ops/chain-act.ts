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
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { address, compileTransaction, createNoopSigner, type Address, type Instruction } from "@solana/kit";
import { VersionedMessage, VersionedTransaction } from "@solana/web3.js";
import type { SolanaRpc } from "@brot/sdk/read";
import { messageFor, simulate, summarizeMessage, type Simulation } from "@brot/sdk/tx";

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
  simulation: PreparedAct["simulation"];
};

const errorOf = (s: Simulation) =>
  s.ok
    ? null
    : (s.errorMessage ?? s.errorName ?? JSON.stringify(s.err, (_, v) => (typeof v === "bigint" ? v.toString() : v)));

/** `ix`, built with `signer` as a no-op signer, in its message: summarized from its bytes and simulated. */
export async function prepareAct(rpc: SolanaRpc, ix: Instruction, signer: string): Promise<PreparedAct> {
  const payer = createNoopSigner(address(signer));
  const message = await messageFor(rpc, payer, ix);
  const messageBytes = new Uint8Array(compileTransaction(message).messageBytes);
  const summary = summarizeMessage(messageBytes, { signer: payer.address });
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

/** `ix` for the multisig: its instruction as a transaction builder imports it, simulated with `authority`. */
export async function proposalOf(rpc: SolanaRpc, ix: Instruction, authority: string): Promise<PreparedProposal> {
  const signer = createNoopSigner(address(authority));
  const simulation = await simulate(rpc, await messageFor(rpc, signer, ix));
  return {
    authority: signer.address,
    instruction: describe(ix),
    simulation: { ok: simulation.ok, error: errorOf(simulation), logs: simulation.logs },
  };
}

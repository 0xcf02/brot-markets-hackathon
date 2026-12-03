/**
 * Purpose: a change to the platform's wallets prepared for the multisig, without React and without any key: the
 *          instruction built by the SDK's own builders (the fee recipient, the team, the admin's transfer, the pause
 *          and its end) with the authority the chain names now as a signer that cannot sign (Kit's no-op signer),
 *          then simulated on the cluster without signatures, so the team sees before any vote whether the program
 *          would accept it. The result is the instruction as any multisig imports it: program, accounts with their
 *          signer and writable flags, data in base64 and base58. Nothing here signs or sends.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 *
 * The multisig product is chosen in Sprint 16; until then the admin is a single key, and the same instruction is what
 * its owner signs. A program upgrade (the loader's own instruction, with a buffer) is not prepared here yet.
 */
import { AccountRole, address, createNoopSigner, getBase58Decoder, getBase64Decoder, isAddress } from "@solana/kit";
import type { Address, Instruction } from "@solana/kit";

import { teamOf, tx, type Cluster, type GlobalConfig, type SolanaRpc } from "@/lib/brot";
import { SITE_CLUSTER } from "@/lib/config";

export type ChangeKind = "setFeeRecipient" | "setTeam" | "transferAdmin" | "pauseEntries" | "resumeEntries";

export const CHANGES: Record<ChangeKind, { label: string; input: "address" | "addresses" | null; by: string }> = {
  setFeeRecipient: { label: "Set the fee recipient", input: "address", by: "admin" },
  setTeam: { label: "Replace the team keys", input: "addresses", by: "admin" },
  transferAdmin: { label: "Name a new admin", input: "address", by: "admin" },
  pauseEntries: { label: "Pause entries and openings", input: null, by: "a team key" },
  resumeEntries: { label: "Resume entries and openings", input: null, by: "admin" },
};

export type Prepared = {
  kind: ChangeKind;
  authority: Address;
  instruction: {
    program: string;
    accounts: { address: string; signer: boolean; writable: boolean }[];
    data_base64: string;
    data_base58: string;
  };
  simulation: { ok: boolean; error: string | null; logs: readonly string[] };
};

const words = (raw: string) => raw.split(/[\s,]+/).filter(Boolean);

/** The input's addresses, or the reason it is refused. */
export function parseInput(kind: ChangeKind, raw: string): Address[] | { refused: string } {
  const need = CHANGES[kind].input;
  if (need === null) return [];
  const parts = words(raw);
  const bad = parts.find((p) => !isAddress(p));
  if (bad) return { refused: `Not a Solana address: ${bad.slice(0, 12)}…` };
  if (need === "address" && parts.length !== 1) return { refused: "Exactly one address" };
  if (need === "addresses" && (parts.length === 0 || parts.length > tx.MAX_TEAM))
    return { refused: `From one to ${tx.MAX_TEAM} addresses` };
  if (new Set(parts).size !== parts.length) return { refused: "An address appears twice" };
  return parts.map((p) => address(p));
}

/** Who signs `kind` on the chain now: the admin, or for a pause the first team key. */
export function authorityOf(kind: ChangeKind, config: GlobalConfig): Address | null {
  if (kind === "pauseEntries") return teamOf(config)[0] ?? null;
  return config.admin;
}

/**
 * The instruction of `kind`. A role change carries the ledger rules on devnet (Sprint 55: the program refuses a key that is the ledger's poster),
 * so it is built for the site's own cluster; mainnet's build has no ledger and takes none.
 */
export async function buildChange(
  kind: ChangeKind,
  input: Address[],
  authority: Address,
  cluster: Cluster = SITE_CLUSTER,
): Promise<Instruction> {
  const signer = createNoopSigner(authority);
  switch (kind) {
    case "setFeeRecipient":
      return tx.buildSetFeeRecipient({ admin: signer, feeRecipient: input[0] });
    case "setTeam":
      return tx.buildSetTeam({ admin: signer, team: input, cluster });
    case "transferAdmin":
      return tx.buildTransferAdmin({ admin: signer, newAdmin: input[0], cluster });
    case "pauseEntries":
      return tx.buildPauseEntries({ teamMember: signer });
    case "resumeEntries":
      return tx.buildResumeEntries({ admin: signer });
  }
}

/** The instruction as a multisig imports it. */
export function describe(ix: Instruction): Prepared["instruction"] {
  const data = ix.data ?? new Uint8Array();
  return {
    program: ix.programAddress,
    accounts: (ix.accounts ?? []).map((a) => ({
      address: a.address,
      signer: a.role === AccountRole.READONLY_SIGNER || a.role === AccountRole.WRITABLE_SIGNER,
      writable: a.role === AccountRole.WRITABLE || a.role === AccountRole.WRITABLE_SIGNER,
    })),
    data_base64: getBase64Decoder().decode(data),
    data_base58: getBase58Decoder().decode(data),
  };
}

export async function prepareChange(
  rpc: SolanaRpc,
  kind: ChangeKind,
  input: Address[],
  authority: Address,
): Promise<Prepared> {
  const ix = await buildChange(kind, input, authority);
  const result = await tx.simulate(rpc, await tx.messageFor(rpc, createNoopSigner(authority), ix));
  const error = result.ok
    ? null
    : (result.errorMessage ??
      result.errorName ??
      JSON.stringify(result.err, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
  return { kind, authority, instruction: describe(ix), simulation: { ok: result.ok, error, logs: result.logs } };
}

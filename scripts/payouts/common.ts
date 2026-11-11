/**
 * Purpose: what the payout commands share (Sprint 31), beside the referral's (scripts/referral/common.ts, whose flags,
 *          file and batch checks they reuse): the program named by `--program`, the payer by `--payer` and the multisig
 *          vault by `--multisig` (addresses), a program's ledger named `payouts-<program>.sqlite` (so the payer's other
 *          programs' ledgers are its siblings), the RPC from the environment (PAYOUTS_RPC_URL_FILE or PAYOUTS_RPC_URL; a
 *          file wins over its variable, as a systemd credential does; `https://` only since the fix round; the URL is
 *          never printed), every file a command writes created new with mode 0600, and how a command ends: its output
 *          on stdout; a refusal by its name and message; any other failure by its name only, since an RPC error's
 *          message could quote the URL and its key. Exit status 1 on any failure.
 * Version: 0.1.0 (the fix round: https only, the multisig, the ledger's name, files 0600)
 * Sprint:  31 (the payout pipeline)
 */
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { address } from "@solana/kit";
import { rpcFor, type SolanaRpc } from "@brot/sdk/read";

import { programOf, type PayoutProgram } from "../../services/ledger/src/payouts/programs";
import { need, UsageError, type Env, type Flags } from "../referral/common";

export { batchNumber, existing, need, parseFlags, UsageError, type Env, type Flags } from "../referral/common";

export function programFlag(flags: Flags): PayoutProgram {
  try {
    return programOf(need(flags, "program"));
  } catch (caught) {
    throw new UsageError(caught instanceof Error ? caught.message : "--program is not a payout program");
  }
}

/** The address a flag names. */
export function addressFlag(flags: Flags, name: string): string {
  try {
    return address(need(flags, name));
  } catch (caught) {
    if (caught instanceof UsageError) throw caught;
    throw new UsageError(`--${name} is not an address`);
  }
}

export const payerOf = (flags: Flags) => addressFlag(flags, "payer");

/** `--ledger`, which must be the program's own file name, `payouts-<program>.sqlite`. */
export function ledgerFlag(flags: Flags, program: PayoutProgram): string {
  const path = need(flags, "ledger");
  if (basename(path) !== `payouts-${program.name}.sqlite`)
    throw new UsageError(`--ledger must be the program's own file, payouts-${program.name}.sqlite`);
  return path;
}

/** The RPC the commands read through; `https://` only, and its URL is never printed. */
export function rpcFromEnv(env: Env, read = (path: string) => readFileSync(path, "utf8")): SolanaRpc {
  const file = env.PAYOUTS_RPC_URL_FILE?.trim();
  const url = file ? read(file).trim() : env.PAYOUTS_RPC_URL?.trim();
  if (!url) throw new UsageError("set PAYOUTS_RPC_URL_FILE (or PAYOUTS_RPC_URL on a development machine)");
  if (!/^https:\/\/[^\s'"`]+$/i.test(url)) throw new UsageError("PAYOUTS_RPC_URL must be an https:// URL");
  return rpcFor(url);
}

/** A new file with mode 0600 (refused when it exists), whatever the shell's umask. */
export function writeNew(path: string, text: string): void {
  writeFileSync(path, text, { mode: 0o600, flag: "wx" });
  chmodSync(path, 0o600);
}

const TOLD = new Set([
  ...["UsageError", "BatchRefused", "LedgerRefused", "StatementRefused", "RangeError", "PriceRefused"],
  "PlanRefused",
]);

/** Prints the command's output; on a failure, its name (and message for a refusal), with exit status 1. */
export async function runCommand(work: () => Promise<string>): Promise<void> {
  try {
    process.stdout.write(await work());
  } catch (caught) {
    const error = caught instanceof Error ? caught : new Error("unknown failure");
    console.error(TOLD.has(error.name) ? `${error.name}: ${error.message}` : `failed: ${error.name}`);
    process.exit(1);
  }
}

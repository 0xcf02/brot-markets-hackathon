/**
 * Purpose: what the payout commands share (Sprint 31), beside the referral's (scripts/referral/common.ts, whose flags,
 *          file and batch checks they reuse): the program named by `--program`, the payer by `--payer` (an address),
 *          the RPC from the environment (PAYOUTS_RPC_URL_FILE or PAYOUTS_RPC_URL; a file wins over its variable, as a
 *          systemd credential does; the URL is never printed), and how a command ends: its output on stdout; a refusal
 *          by its name and message; any other failure by its name only, since an RPC error's message could quote the
 *          URL and its key. Exit status 1 on any failure.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import { readFileSync } from "node:fs";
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

export function payerOf(flags: Flags): string {
  try {
    return address(need(flags, "payer"));
  } catch (caught) {
    if (caught instanceof UsageError) throw caught;
    throw new UsageError("--payer is not an address");
  }
}

/** The RPC the commands read through; its URL is never printed. */
export function rpcFromEnv(env: Env, read = (path: string) => readFileSync(path, "utf8")): SolanaRpc {
  const file = env.PAYOUTS_RPC_URL_FILE?.trim();
  const url = file ? read(file).trim() : env.PAYOUTS_RPC_URL?.trim();
  if (!url) throw new UsageError("set PAYOUTS_RPC_URL_FILE (or PAYOUTS_RPC_URL on a development machine)");
  if (!/^https?:\/\//i.test(url)) throw new UsageError("PAYOUTS_RPC_URL is not an http(s) URL");
  return rpcFor(url);
}

const TOLD = new Set(["UsageError", "BatchRefused", "LedgerRefused", "StatementRefused", "RangeError", "PriceRefused"]);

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

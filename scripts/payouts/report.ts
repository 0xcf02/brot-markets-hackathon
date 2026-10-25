/**
 * Purpose: the public report of one program's batch (Sprint 31; services/ledger/src/payouts/report.ts): the wallets the
 *          batch paid and those still pending, with amounts in SOL (totals only for the voucher batches), the batch's
 *          total and the funding it asked and received, nothing else; written to --out as a new file with mode 0600
 *          (the fix round: whoever publishes it copies it out), or printed. From the ledger alone, read-only.
 * Version: 0.1.0 (the fix round: mode 0600)
 * Sprint:  31 (the payout pipeline)
 *
 * Run: bun scripts/payouts/report.ts --program <program> --ledger <payouts-<program>.sqlite> --batch <n> [--out <file>]
 */
import { existsSync } from "node:fs";

import { payoutDomain } from "../../services/ledger/src/domains";
import { publicReport } from "../../services/ledger/src/payouts/report";
import { openDomain } from "../../services/ledger/src/store";
import { batchNumber, ledgerFlag, need, parseFlags, programFlag, runCommand, UsageError, writeNew } from "./common";

export async function reportCommand(argv: readonly string[]): Promise<string> {
  const flags = parseFlags(argv, ["program", "ledger", "batch", "out"], []);
  const program = programFlag(flags);
  const batch = batchNumber(need(flags, "batch"));
  const path = ledgerFlag(flags, program);
  if (!existsSync(path)) throw new UsageError(`--ledger: no such file: ${path}`);
  const ledger = openDomain(path, payoutDomain(program.name), { readonly: true });
  try {
    const text = publicReport(ledger, program, batch);
    if (typeof flags.out !== "string") return text;
    writeNew(flags.out, text);
    return `Written (mode 0600): ${flags.out}\n`;
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await runCommand(() => reportCommand(process.argv.slice(2)));

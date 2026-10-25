/**
 * Purpose: the public report of one program's batch (Sprint 31; services/ledger/src/payouts/report.ts): the wallets the
 *          batch paid and those still pending, with amounts in SOL, the batch's total and the funding it asked and
 *          received, nothing else; written to --out (a new file, mode 0644) or printed. From the ledger alone, read-only.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 *
 * Run: bun scripts/payouts/report.ts --program <program> --ledger <file> --batch <n> [--out <public file>]
 */
import { writeFileSync } from "node:fs";

import { payoutDomain } from "../../services/ledger/src/domains";
import { publicReport } from "../../services/ledger/src/payouts/report";
import { openDomain } from "../../services/ledger/src/store";
import { batchNumber, existing, need, parseFlags, programFlag, runCommand } from "./common";

export async function reportCommand(argv: readonly string[]): Promise<string> {
  const flags = parseFlags(argv, ["program", "ledger", "batch", "out"], []);
  const program = programFlag(flags);
  const batch = batchNumber(need(flags, "batch"));
  const ledger = openDomain(existing(flags, "ledger"), payoutDomain(program.name), { readonly: true });
  try {
    const text = publicReport(ledger, program, batch);
    if (typeof flags.out !== "string") return text;
    writeFileSync(flags.out, text, { mode: 0o644, flag: "wx" });
    return `Written: ${flags.out}\n`;
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await runCommand(() => reportCommand(process.argv.slice(2)));

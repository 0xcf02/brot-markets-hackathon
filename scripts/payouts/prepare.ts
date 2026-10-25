/**
 * Purpose: the weekly payout pipeline's first command, for one program (Sprint 31; spec 1.0 §9.4; flows §3.14), run on
 *          the server as the ledger's user: it reads the program's statement (a JSON file its engine wrote, Sprint 32),
 *          syncs the program's ledger with what the payer's history shows landed (its lines and its fundings), and
 *          prepares the week's batch (services/ledger/src/payouts/routine.ts). With --dry-run it does all that on a
 *          throwaway copy of the ledger and prints the summary, nothing written anywhere: that is the batch a person
 *          approves, and the funding the multisig then sends the payer (only the batch's total and a small reserve, under
 *          the memo the summary names). Without it, once the payer holds what the batch needs, it writes the ledger's
 *          rows and, in --out, the summary and the signing file (Bash for a transfer program, JSON for the voucher
 *          batches), refused before any row is committed when --out already holds that batch's files; each transfer
 *          simulated first (scripts/referral/simulate.ts). A ledger is started only with --new-ledger. It holds no key
 *          and signs nothing.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 *
 * Run (the RPC URL from a credential file, never on the command line):
 *   PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/prepare.ts --program <bd|sponsor-bd|seeder-rebate|vouchers> \
 *     --ledger <payouts-<program>.sqlite> --payer <operations wallet or voucher authority> --statement <file.json> \
 *     [--out <dir>] [--dry-run] [--new-ledger]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SolanaRpc } from "@brot/sdk/read";

import { payoutDomain } from "../../services/ledger/src/domains";
import { parseEarned } from "../../services/ledger/src/payouts/earned";
import { prepareBatch } from "../../services/ledger/src/payouts/routine";
import { domainCopy, openDomain } from "../../services/ledger/src/store";
import { simulationCheck } from "../referral/simulate";
import {
  existing,
  need,
  parseFlags,
  payerOf,
  programFlag,
  rpcFromEnv,
  runCommand,
  UsageError,
  type Env,
} from "./common";

export async function prepareCommand(argv: readonly string[], env: Env, rpcOf: (env: Env) => SolanaRpc = rpcFromEnv) {
  const flags = parseFlags(argv, ["program", "ledger", "payer", "statement", "out"], ["dry-run", "new-ledger"]);
  const dryRun = flags["dry-run"] === true;
  const program = programFlag(flags);
  const [ledgerPath, payer] = [need(flags, "ledger"), payerOf(flags)];
  const earned = parseEarned(readFileSync(existing(flags, "statement"), "utf8"), program.name);
  if (existsSync(ledgerPath) === (flags["new-ledger"] === true))
    throw new UsageError(
      existsSync(ledgerPath) ? "--new-ledger: the ledger exists" : "--ledger: no such file (--new-ledger starts one)",
    );
  const out = dryRun ? null : need(flags, "out");
  const rpc = rpcOf(env);
  const spec = payoutDomain(program.name);
  const ledger = dryRun ? domainCopy(existsSync(ledgerPath) ? ledgerPath : null, spec) : openDomain(ledgerPath, spec);
  try {
    const beforeWrite = (_: unknown, names: string[]) => {
      for (const name of names)
        if (out !== null && existsSync(join(out, name)))
          throw new UsageError(`--out already holds ${name} from another run: move it away, nothing was written`);
    };
    const canCredit = program.kind === "transfer" ? simulationCheck(rpc, payer) : undefined;
    const now = Math.floor(Date.now() / 1_000);
    const p = await prepareBatch({ rpc, ledger, program, earned, payer, dryRun, now, canCredit, beforeWrite });
    if (out === null) return p.summary;
    if (!p.written) return "Nothing owed: no batch prepared.\n";
    mkdirSync(out, { recursive: true });
    const files = [join(out, `${program.name}-batch-${p.plan.batch}.txt`)];
    writeFileSync(files[0]!, p.summary, { mode: 0o640, flag: "wx" });
    if (p.file !== null) {
      files.push(join(out, p.file.name));
      writeFileSync(files[1]!, p.file.text, { mode: p.file.mode, flag: "wx" });
    }
    return `${p.summary}\nWritten: ${files.join(", ")}\n`;
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await runCommand(() => prepareCommand(process.argv.slice(2), process.env));

/**
 * Purpose: the weekly payout pipeline's second command, for one program (Sprint 31): after a person ran a batch's
 *          signing file (or signed its vouchers in the panel), it reads the payer's history at `finalized` and records in
 *          the program's ledger each line that landed under the program's memo and each funding that reached the payer
 *          under `brot-funding:<program>:<batch>`, by its signature (services/ledger/src/payouts/landed.ts), with a note
 *          for anything that was not the prepared line; then, with --cancel, gives up what is left of that batch, owed
 *          again in the next one. It prints what it recorded and each batch's rows by status. It holds no key.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 *
 * Run: PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/record.ts --program <program> --ledger <file> --payer <wallet> \
 *        [--cancel <batch>]
 */
import type { SolanaRpc } from "@brot/sdk/read";

import { payoutDomain } from "../../services/ledger/src/domains";
import { solOf } from "../../services/ledger/src/payouts/programs";
import { recordPayouts } from "../../services/ledger/src/payouts/routine";
import { openDomain } from "../../services/ledger/src/store";
import { batchNumber, existing, parseFlags, payerOf, programFlag, rpcFromEnv, runCommand, type Env } from "./common";

export async function recordCommand(argv: readonly string[], env: Env, rpcOf: (env: Env) => SolanaRpc = rpcFromEnv) {
  const flags = parseFlags(argv, ["program", "ledger", "payer", "cancel"], []);
  const program = programFlag(flags);
  const cancel = typeof flags.cancel === "string" ? batchNumber(flags.cancel) : undefined;
  const payer = payerOf(flags);
  const rpc = rpcOf(env);
  const ledger = openDomain(existing(flags, "ledger"), payoutDomain(program.name));
  try {
    const { scan, cancelled, status } = await recordPayouts({ rpc, ledger, program, payer, cancel });
    const byBatch = new Map<number, string[]>();
    for (const s of status) byBatch.set(s.batch, [...(byBatch.get(s.batch) ?? []), `${s.n} ${s.status}`]);
    return [
      `Read ${scan.scanned} transaction(s) of the ${program.payer}; recorded ${scan.recorded.length} line(s) and ` +
        `${scan.fundings.length} funding transfer(s).`,
      ...scan.recorded.map(
        ({ landing: l, note }) =>
          `  batch ${l.batch} #${l.idx}  ${l.wallet}  ${solOf(l.lamports)} SOL  ${l.signature}${note ? `  (${note})` : ""}`,
      ),
      ...scan.fundings.map((f) => `  funding of batch ${f.batch}: ${solOf(f.lamports)} SOL  ${f.signature}`),
      ...(scan.stoppedAt === null ? [] : [`The node has not returned ${scan.stoppedAt} yet: run record again later.`]),
      ...(cancel === undefined ? [] : [`Cancelled ${cancelled} line(s) of batch ${cancel}: owed again.`]),
      ...[...byBatch].map(([batch, counts]) => `Batch ${batch}: ${counts.join(", ")}.`),
      "",
    ].join("\n");
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await runCommand(() => recordCommand(process.argv.slice(2), process.env));

/**
 * Purpose: the weekly payout pipeline's second command, for one program (Sprint 31): after a person ran a batch's plan
 *          through the signer (or signed its vouchers in the panel), it reads the payer's history at `finalized` and
 *          records in the program's ledger each line that landed under the program's memo and each funding that reached
 *          the payer under `brot-funding:<program>:<batch>`, counted only from the multisig vault `--multisig` names
 *          (services/ledger/src/payouts/landed.ts; SOL, and the BD's fixed pay in USDC of the cluster's mint), with a note for anything that was not the prepared line; then, with
 *          --cancel, gives up what is left of that batch, owed again in the next one. It prints what it recorded and each
 *          batch's rows by status. It holds no key.
 * Version: 0.1.0 (the fix round: the multisig vault's fundings only)
 * Sprint:  31 (the payout pipeline)
 *
 * Run: PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/record.ts --program <program> --ledger <payouts-<program>.sqlite> \
 *        --payer <wallet> --multisig <vault> [--cancel <batch>]
 */
import { existsSync } from "node:fs";
import type { SolanaRpc } from "@brot/sdk/read";

import { payoutDomain } from "../../services/ledger/src/domains";
import { solOf } from "../../services/ledger/src/payouts/programs";
import { usdcOf } from "../../services/ledger/src/payouts/usdc";
import { recordPayouts } from "../../services/ledger/src/payouts/routine";
import { openDomain } from "../../services/ledger/src/store";
import * as C from "./common";
import { usdcMintOf } from "./prepare";

export async function recordCommand(
  argv: readonly string[],
  env: C.Env,
  rpcOf: (env: C.Env) => SolanaRpc = C.rpcFromEnv,
) {
  const flags = C.parseFlags(argv, ["program", "ledger", "payer", "multisig", "cancel"], []);
  const program = C.programFlag(flags);
  const cancel = typeof flags.cancel === "string" ? C.batchNumber(flags.cancel) : undefined;
  const [payer, multisig, path] = [C.payerOf(flags), C.addressFlag(flags, "multisig"), C.ledgerFlag(flags, program)];
  if (!existsSync(path)) throw new C.UsageError(`--ledger: no such file: ${path}`);
  const rpc = rpcOf(env);
  const ledger = openDomain(path, payoutDomain(program.name));
  try {
    const usdcMint = await usdcMintOf(rpc, program, env);
    const { scan, cancelled, status } = await recordPayouts({
      rpc,
      ledger,
      program,
      payer,
      multisig,
      usdcMint,
      cancel,
    });
    const byBatch = new Map<number, string[]>();
    for (const s of status) byBatch.set(s.batch, [...(byBatch.get(s.batch) ?? []), `${s.n} ${s.status}`]);
    return [
      `Read ${scan.scanned} transaction(s) of the ${program.payer}; recorded ${scan.recorded.length} line(s) and ` +
        `${scan.fundings.length} funding transfer(s).`,
      ...scan.recorded.map(
        ({ landing: l, note }) =>
          `  batch ${l.batch} #${l.idx}  ${l.wallet}  ${l.asset === "usdc" ? `${usdcOf(l.lamports)} USDC` : `${solOf(l.lamports)} SOL`}` +
          `  ${l.signature}${note ? `  (${note})` : ""}`,
      ),
      ...scan.fundings.map(
        (f) =>
          `  funding of batch ${f.batch}: ${f.asset === "usdc" ? `${usdcOf(f.lamports)} USDC` : `${solOf(f.lamports)} SOL`}  ${f.signature}` +
          `${f.accepted ? "" : `  (from ${f.sender}, not the multisig vault: never counted)`}`,
      ),
      ...(scan.stoppedAt === null ? [] : [`The node has not returned ${scan.stoppedAt} yet: run record again later.`]),
      ...(cancel === undefined ? [] : [`Cancelled ${cancelled} line(s) of batch ${cancel}: owed again.`]),
      ...[...byBatch].map(([batch, counts]) => `Batch ${batch}: ${counts.join(", ")}.`),
      "",
    ].join("\n");
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await C.runCommand(() => recordCommand(process.argv.slice(2), process.env));

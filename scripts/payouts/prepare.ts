/**
 * Purpose: the weekly payout pipeline's first command, for one program (Sprint 31; spec 1.0 §9.4; flows §3.14), run on
 *          the server as the ledger's user: it reads the program's statement (a JSON file its engine wrote, Sprint 32),
 *          syncs the program's ledger with what the payer's history shows landed (its lines and its fundings from the
 *          multisig vault), and prepares the week's batch (services/ledger/src/payouts/routine.ts). With --dry-run it
 *          does all that on a throwaway copy of the ledger and prints the summary, nothing written anywhere: that is the
 *          batch a person approves (its lines' digest) and the funding the multisig vault then sends under the batch's own
 *          memo. Without it, once that funding has landed, `--approved <digest>` must repeat the dry run's digest; the
 *          plan file (JSON, for scripts/payouts/sign.ts or the panel) and the summary are written new in --out, mode
 *          0600, BEFORE the batch is recorded, and removed if recording fails; each transfer simulated first. What the
 *          payer's other programs' open batches still need is read from their ledgers beside this one, so one batch
 *          never spends another's funding, in SOL or USDC. The BD program's fixed pay and the sponsor's BD on a USDC
 *          prize (2026-11-11) are USDC of the cluster's mint (services/ledger/src/config.ts, by the RPC's genesis hash;
 *          PAYOUTS_USDC_MINT on a local cluster only). A ledger is started only with --new-ledger. It holds no key and
 *          signs nothing.
 * Version: 0.2.0 (the sponsor's BD in USDC; 0.1.0, the fix round)
 * Sprint:  31 (the payout pipeline)
 *
 * Run (the RPC URL from a credential file, never on the command line):
 *   PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/prepare.ts --program <bd|sponsor-bd|seeder-rebate|vouchers> \
 *     --ledger <dir>/payouts-<program>.sqlite --payer <operations wallet or voucher authority> --multisig <vault> \
 *     --statement <file.json> (--dry-run | --approved <digest> --out <dir>) [--valid-hours <1-168>] [--new-ledger]
 */
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SolanaRpc } from "@brot/sdk/read";

import { payoutDomain } from "../../services/ledger/src/domains";
import { parseEarned } from "../../services/ledger/src/payouts/earned";
import { outstandingFor } from "../../services/ledger/src/payouts/ledger";
import { FEE_PER_LINE, paysUsdc, PROGRAMS, type PayoutProgram } from "../../services/ledger/src/payouts/programs";
import { prepareBatch } from "../../services/ledger/src/payouts/routine";
import { domainCopy, openDomain } from "../../services/ledger/src/store";
import { usdcMintFor } from "../../services/ledger/src/payouts/usdc";
import { simulationCheck } from "../referral/simulate";
import * as C from "./common";

/** What `payer`'s open batches of the other programs still need, in SOL and USDC, from their ledgers beside this one. */
export function othersOutstanding(ledgerPath: string, program: PayoutProgram, payer: string) {
  const total = { sol: 0n, usdc: 0n };
  for (const other of Object.values(PROGRAMS)) {
    const path = join(dirname(ledgerPath), `payouts-${other.name}.sqlite`);
    if (other.name === program.name || !existsSync(path)) continue;
    const ledger = openDomain(path, payoutDomain(other.name), { readonly: true });
    try {
      total.sol += outstandingFor(ledger, payer, FEE_PER_LINE);
      total.usdc += outstandingFor(ledger, payer, FEE_PER_LINE, "usdc");
    } finally {
      ledger.close();
    }
  }
  return total;
}

/**
 * The cluster's USDC mint for a program that pays USDC (config.ts, by the RPC's genesis hash): the BD's fixed pay and,
 * since 2026-11-11, the sponsor's BD on a USDC prize (`paysUsdc`); null for the others. Both commands read it here, so
 * `record` books the USDC lines that `prepare` planned and a cancelled batch's never pay twice (the reviews).
 */
export async function usdcMintOf(rpc: SolanaRpc, program: PayoutProgram, env: C.Env): Promise<string | null> {
  if (!paysUsdc(program)) return null;
  try {
    return usdcMintFor(await rpc.getGenesisHash().send(), env);
  } catch (caught) {
    throw new C.UsageError(
      caught instanceof Error && caught.name === "MintRefused" ? caught.message : "the genesis hash",
    );
  }
}

export async function prepareCommand(
  argv: readonly string[],
  env: C.Env,
  rpcOf: (env: C.Env) => SolanaRpc = C.rpcFromEnv,
) {
  const values = ["program", "ledger", "payer", "multisig", "statement", "out", "approved", "valid-hours"];
  const flags = C.parseFlags(argv, values, ["dry-run", "new-ledger"]);
  const dryRun = flags["dry-run"] === true;
  const program = C.programFlag(flags);
  const [ledgerPath, payer, multisig] = [
    C.ledgerFlag(flags, program),
    C.payerOf(flags),
    C.addressFlag(flags, "multisig"),
  ];
  const earned = parseEarned(readFileSync(C.existing(flags, "statement"), "utf8"), program.name);
  if (existsSync(ledgerPath) === (flags["new-ledger"] === true))
    throw new C.UsageError(
      existsSync(ledgerPath) ? "--new-ledger: the ledger exists" : "--ledger: no such file (--new-ledger starts one)",
    );
  const hours = typeof flags["valid-hours"] === "string" ? Number(flags["valid-hours"]) : 24;
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw new C.UsageError("--valid-hours must be 1 to 168");
  const out = dryRun ? null : C.need(flags, "out");
  const approved = dryRun ? undefined : C.need(flags, "approved");
  const rpc = rpcOf(env);
  const spec = payoutDomain(program.name);
  const ledger = dryRun ? domainCopy(existsSync(ledgerPath) ? ledgerPath : null, spec) : openDomain(ledgerPath, spec);
  const written: string[] = [];
  try {
    const persist = (files: { name: string; text: string }[]) => {
      mkdirSync(out!, { recursive: true, mode: 0o700 });
      for (const f of files) {
        if (existsSync(join(out!, f.name)))
          throw new C.UsageError(`--out already holds ${f.name} from another run: move it away, nothing was written`);
      }
      for (const f of files) (C.writeNew(join(out!, f.name), f.text), written.push(join(out!, f.name)));
      return () => written.forEach((path) => rmSync(path, { force: true }));
    };
    const canCredit = program.kind === "transfer" ? simulationCheck(rpc, payer) : undefined;
    const others = othersOutstanding(ledgerPath, program, payer);
    const p = await prepareBatch({
      ...{ rpc, ledger, program, earned, payer, multisig, dryRun, approved, canCredit, persist },
      ...{
        now: Math.floor(Date.now() / 1_000),
        validSeconds: hours * 3_600,
        usdcMint: await usdcMintOf(rpc, program, env),
      },
      ...{ othersOutstanding: others.sol, othersOutstandingUsdc: others.usdc },
    });
    if (out === null) return p.summary;
    if (!p.written) return "Nothing owed: no batch prepared.\n";
    return `${p.summary}\nWritten (mode 0600): ${written.join(", ")}\n`;
  } finally {
    ledger.close();
  }
}

if (import.meta.main) await C.runCommand(() => prepareCommand(process.argv.slice(2), process.env));

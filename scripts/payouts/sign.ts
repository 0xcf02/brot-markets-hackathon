/**
 * Purpose: the one signer of the transfer programs' plans (Sprint 31's fix rounds, the red team's findings): a fixed,
 *          committed, reviewed script that reads a plan as data and never runs any text a plan carries. A person runs it
 *          ONCE where the operations wallet signs (a keypair file or a Ledger), never on the server. Before any send it
 *          checks, and refuses on the first failure: the file's SHA-256 against the one `prepare` printed; the lines'
 *          digest against `--approved`, which the person copies from the multisig's approval record; every field
 *          (plan-check.ts); a transfer program; the batch's run lock (sign-lock.ts: a batch started once on this
 *          machine never runs again, whatever file carries it); the RPC URL and SIGNER (sign-cli.ts); the cluster's
 *          genesis hash and the signer's address through the CLI; then the chain's checks: NOT_AFTER against the
 *          chain's clock, the payer's history at `confirmed` back to the prepare slot for a replay or a superseded plan
 *          (replay.ts), the vault's funding read back, the payer's balance at `confirmed`, and for the BD's fixed pay in
 *          USDC the mint, its decimals, the source's owner and each account's derivation (sign-usdc.ts). It prints every
 *          line (recipient, amount, asset, memo) and the batch's totals and waits for `send <program> <batch>` typed;
 *          then it takes the lock, exclusively, runs the chain's checks again (the third round: another machine may
 *          have run the batch while this one waited), and sends each line, one `solana transfer` or `spl-token
 *          transfer`, every value its own argument, each confirmed at `confirmed` before the next; a send not
 *          confirmed stops the run. The CLI's output is captured and a failure told with its URLs redacted; the RPC URL
 *          lives only in a private temporary CLI config (mode 600, removed after). Nothing is retried.
 * Version: 0.3.0 (the third fix round: the lock first, the checks again, a stop on an unconfirmed send)
 * Sprint:  31 (the payout pipeline)
 *
 * Run: SIGNER=usb://ledger PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/sign.ts --plan <plan.json> \
 *        --sha256 <hex, from prepare> --approved <the lines' digest, from the multisig's approval record>
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readChainTime, rpcFor, type SolanaRpc } from "@brot/sdk/read";
import { address } from "@solana/kit";

import {
  checkPlan,
  PlanRefused,
  type CheckedLine,
  type CheckedPlan,
} from "../../services/ledger/src/payouts/plan-check";
import { sha256Of } from "../../services/ledger/src/payouts/plan-file";
import { PROGRAMS, solOf } from "../../services/ledger/src/payouts/programs";
import { fundingCheck, replayCheck } from "../../services/ledger/src/payouts/replay";
import { afterAStop } from "../../services/ledger/src/payouts/summary";
import { usdcOf } from "../../services/ledger/src/payouts/usdc";
import { need, parseFlags, runCommand, UsageError, type Env } from "./common";
import { cliRunner, failureOf, sendConfirmed, signerSettings, type Runner } from "./sign-cli";
import { batchKey, checkUnlocked, LOCK_DIR, takeLock } from "./sign-lock";
import { checkUsdc, usdcArgv } from "./sign-usdc";

export { cliRunner, signerSettings, type Runner } from "./sign-cli";

const HEX = /^[0-9a-f]{64}$/;

/** The plan read, its SHA-256 and its lines' digest compared, then checked field by field. */
function readPlan(argv: readonly string[], read: (path: string) => string | Buffer) {
  const flags = parseFlags(argv, ["plan", "sha256", "approved"], []);
  const path = need(flags, "plan");
  const [sha256, approved] = [need(flags, "sha256").toLowerCase(), need(flags, "approved").toLowerCase()];
  if (!HEX.test(sha256)) throw new UsageError("--sha256 must be the 64 hex characters prepare printed");
  if (!HEX.test(approved)) throw new UsageError("--approved must be the 64 hex characters of the approved digest");
  const bytes = read(path);
  if (sha256Of(bytes) !== sha256) throw new PlanRefused("the plan's SHA-256 is not the one given: nothing sent");
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString());
  } catch {
    throw new PlanRefused("the plan is not JSON: nothing sent");
  }
  const plan = checkPlan(json);
  if (plan.kind !== "transfer") throw new PlanRefused("a voucher batch is signed in the team panel: nothing sent");
  if (plan.lines_digest !== approved)
    throw new PlanRefused("the plan's lines are not the ones the multisig approved (--approved): nothing sent");
  return { plan, sha256 };
}

const amountOf = (l: CheckedLine) =>
  l.asset === "usdc" ? `${usdcOf(BigInt(l.units))} USDC` : `${solOf(BigInt(l.lamports))} SOL`;

/** Every line and the batch's totals, as the person reviews them before typing the confirmation. */
export function reviewOf(plan: CheckedPlan): string[] {
  const usdc = plan.usdc === undefined ? "" : ` and ${usdcOf(BigInt(plan.usdc.total_units))} USDC`;
  return [
    `${plan.program} batch ${plan.batch}: ${plan.lines.length} line(s), from ${plan.payer}:`,
    ...plan.lines.map((l) => `  ${l.idx}  ${l.wallet}  ${amountOf(l)}  memo ${l.memo}`),
    `Batch total: ${solOf(BigInt(plan.total_lamports))} SOL${usdc}.`,
  ];
}

export const confirmationOf = (plan: CheckedPlan) => `send ${plan.program} ${plan.batch}`;

export async function signPlan(o: {
  argv: readonly string[];
  env: Env;
  read?: (path: string) => string | Buffer;
  run?: Runner;
  rpcOf?: (url: string) => SolanaRpc;
  print?: (line: string) => void;
  /** Asks the person to type the confirmation; stdin by default. */
  confirm?: (question: string) => Promise<string> | string;
  lockDir?: string;
  confirmWait?: () => Promise<void>;
}): Promise<{ sent: number; failed: string[] }> {
  const print = o.print ?? ((line: string) => console.log(line));
  const run = o.run ?? cliRunner;
  const read = o.read ?? ((path: string) => readFileSync(path));
  const { plan } = readPlan(o.argv, read);
  const [lockDir, key] = [o.lockDir ?? LOCK_DIR, batchKey(plan)];
  checkUnlocked(lockDir, key);
  const { rpcUrl, signer } = signerSettings(o.env, (p) => read(p).toString());
  const rpc = (o.rpcOf ?? rpcFor)(rpcUrl);
  const dir = mkdtempSync(join(tmpdir(), "brot-sign-"));
  const cfg = join(dir, "cli.yml");
  try {
    const yml = `json_rpc_url: '${rpcUrl}'\nwebsocket_url: ''\nkeypair_path: '${signer}'\ncommitment: confirmed\n`;
    writeFileSync(cfg, yml, { mode: 0o600 });
    const genesis = run(["solana", "genesis-hash", "-C", cfg]);
    if (genesis.status !== 0)
      throw new PlanRefused(`the CLI could not read the cluster (${failureOf(genesis)}): nothing sent`);
    if (genesis.stdout.trim() !== plan.genesis)
      throw new PlanRefused("the RPC is not the cluster this plan was prepared on: nothing sent");
    if (run(["solana", "address", "-C", cfg, "--keypair", signer]).stdout.trim() !== plan.payer)
      throw new PlanRefused("SIGNER is not the plan's payer: nothing sent");
    // The chain's word, before the prompt and again once the lock is held: another run may finish meanwhile.
    const chainChecks = async () => {
      if ((await readChainTime(rpc)).unixTimestamp > BigInt(plan.not_after))
        throw new PlanRefused("the plan's NOT_AFTER time has passed: prepare a new batch");
      await replayCheck(rpc, plan);
      await fundingCheck(rpc, plan);
      const { value: held } = await rpc.getBalance(address(plan.payer), { commitment: "confirmed" }).send();
      if (BigInt(held) < BigInt(plan.needed_lamports) + BigInt(plan.rent_min_lamports))
        throw new PlanRefused(
          `the payer holds ${held} lamports, below the batch's need and its own minimum: nothing sent`,
        );
      await checkUsdc(rpc, plan, o.env);
    };
    await chainChecks();
    for (const line of reviewOf(plan)) print(line);
    const expected = confirmationOf(plan);
    const ask = o.confirm ?? ((q: string) => globalThis.prompt?.(q) ?? "");
    if ((await ask(`Type "${expected}" to send these lines once; anything else stops: `)).trim() !== expected)
      throw new PlanRefused("not confirmed: nothing sent");
    takeLock(lockDir, key, { program: plan.program, batch: plan.batch });
    await chainChecks();
    const failed: string[] = [];
    let sent = 0;
    for (const l of plan.lines) {
      const sol = ["solana", "transfer", "-C", cfg, "--keypair", signer, "--from", signer, "--fee-payer", signer];
      const argv =
        l.asset === "usdc"
          ? usdcArgv(cfg, signer, plan, l)
          : [...sol, "--allow-unfunded-recipient", "--with-memo", l.memo, l.wallet, solOf(BigInt(l.lamports))];
      const r = await sendConfirmed(rpc, run, argv, { wait: o.confirmWait });
      if (r.ok) {
        sent += 1;
        continue;
      }
      // A send not confirmed stops the run: the lines after it are not sent.
      failed.push(`${l.idx} ${l.wallet} ${amountOf(l)} (${r.detail})`);
      for (const rest of plan.lines.filter((x) => x.idx > l.idx))
        failed.push(`${rest.idx} ${rest.wallet} ${amountOf(rest)} (not sent: the run stopped at line ${l.idx})`);
      break;
    }
    print(`Sent and confirmed ${sent} of ${plan.lines.length} line(s) of ${plan.program} batch ${plan.batch}.`);
    for (const f of failed) print(`  not sent, or not confirmed (one may still land): ${f}`);
    const stop = afterAStop({ program: PROGRAMS[plan.program], batch: plan.batch });
    print(
      failed.length > 0
        ? `This batch stopped short: ${stop}.`
        : `In 2 minutes, on the server: record --program ${plan.program}.`,
    );
    return { sent, failed };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main)
  await runCommand(async () => (await signPlan({ argv: process.argv.slice(2), env: process.env }), ""));

/**
 * Purpose: the one signer of the transfer programs' plans (Sprint 31's fix round, the red team's high finding): a fixed,
 *          committed, reviewed script that reads a plan as data and never runs any text a plan carries. A person runs it
 *          ONCE where the operations wallet signs (a keypair file or a Ledger), never on the server. Before any send it
 *          checks, and refuses on the first failure: the file's SHA-256 against the one `prepare` printed; every field
 *          (plan-check.ts: keys, tokens, integers, the lines against their totals and digest); a transfer program; the
 *          RPC URL (`https://` only, plain characters) and SIGNER (a Ledger URL or an absolute path, plain characters);
 *          the cluster's genesis hash and the signer's address, through the CLI; the chain's clock against the plan's
 *          NOT_AFTER; the payer's history back to the prepare slot for any memo of this batch or a later one
 *          (replay.ts); the batch's own funding from the multisig vault, in SOL and USDC, read back on-chain; the payer's
 *          SOL balance against what the batch needs and its own minimum; and, for the BD's fixed pay in USDC (decision
 *          D), the mint, its decimals, the source's owner and each receiving account's derivation (sign-usdc.ts). Then
 *          one `solana transfer --with-memo` per SOL line and one `spl-token transfer` per USDC line, each value its own
 *          argument (no shell, no generated script), the RPC URL only in a private temporary CLI config (mode 600,
 *          removed after). A failed line is listed and the run goes on; nothing is retried.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 *
 * Run: SIGNER=usb://ledger PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/sign.ts --plan <plan.json> --sha256 <hex>
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readChainTime, rpcFor, type SolanaRpc } from "@brot/sdk/read";
import { address } from "@solana/kit";

import { checkPlan, PlanRefused, type CheckedPlan } from "../../services/ledger/src/payouts/plan-check";
import { sha256Of } from "../../services/ledger/src/payouts/plan-file";
import { PROGRAMS, solOf } from "../../services/ledger/src/payouts/programs";
import { fundingCheck, replayCheck } from "../../services/ledger/src/payouts/replay";
import { afterAStop } from "../../services/ledger/src/payouts/summary";
import { usdcOf } from "../../services/ledger/src/payouts/usdc";
import { need, parseFlags, runCommand, UsageError, type Env } from "./common";
import { checkUsdc, usdcArgv } from "./sign-usdc";

export type Runner = (argv: readonly string[]) => { status: number; stdout: string };

/** The Solana CLI, each value its own argument: no shell ever reads a plan's text. */
export const cliRunner: Runner = (argv) => {
  const r = Bun.spawnSync([...argv], { stdout: "pipe", stderr: "inherit", stdin: "inherit" });
  return { status: r.exitCode ?? 1, stdout: r.stdout.toString() };
};

const RPC = /^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?(\/[A-Za-z0-9._~/%+=&?-]*)?$/;
const SIGNER = /^(usb:\/\/ledger(\?key=\d{1,4}(\/\d{1,4}){0,3})?|\/[A-Za-z0-9._/-]{1,255})$/;

/** The RPC URL and SIGNER from the environment, each checked; their values are never printed. */
export function signerSettings(env: Env, read: (path: string) => string) {
  const file = env.PAYOUTS_RPC_URL_FILE?.trim();
  const rpcUrl = file ? read(file).trim() : (env.PAYOUTS_RPC_URL?.trim() ?? "");
  if (!RPC.test(rpcUrl))
    throw new UsageError("the RPC URL must be https:// with plain characters (PAYOUTS_RPC_URL_FILE)");
  const signer = env.SIGNER?.trim() ?? "";
  if (!SIGNER.test(signer))
    throw new UsageError("SIGNER must be usb://ledger[?key=…] or an absolute path of plain characters");
  return { rpcUrl, signer };
}

/** The plan file read, its SHA-256 compared, parsed and checked field by field. */
function readPlan(argv: readonly string[], read: (path: string) => string | Buffer): CheckedPlan {
  const flags = parseFlags(argv, ["plan", "sha256"], []);
  const [path, expected] = [need(flags, "plan"), need(flags, "sha256").toLowerCase()];
  if (!/^[0-9a-f]{64}$/.test(expected)) throw new UsageError("--sha256 must be the 64 hex characters prepare printed");
  const bytes = read(path);
  if (sha256Of(bytes) !== expected) throw new PlanRefused("the plan's SHA-256 is not the one given: nothing sent");
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString());
  } catch {
    throw new PlanRefused("the plan is not JSON: nothing sent");
  }
  const plan = checkPlan(json);
  if (plan.kind !== "transfer") throw new PlanRefused("a voucher batch is signed in the team panel: nothing sent");
  return plan;
}

export async function signPlan(o: {
  argv: readonly string[];
  env: Env;
  read?: (path: string) => string | Buffer;
  run?: Runner;
  rpcOf?: (url: string) => SolanaRpc;
  print?: (line: string) => void;
}): Promise<{ sent: number; failed: string[] }> {
  const print = o.print ?? ((line: string) => console.log(line));
  const run = o.run ?? cliRunner;
  const read = o.read ?? ((path: string) => readFileSync(path));
  const plan = readPlan(o.argv, read);
  const { rpcUrl, signer } = signerSettings(o.env, (p) => read(p).toString());
  const rpc = (o.rpcOf ?? rpcFor)(rpcUrl);
  const dir = mkdtempSync(join(tmpdir(), "brot-sign-"));
  const cfg = join(dir, "cli.yml");
  try {
    writeFileSync(
      cfg,
      `json_rpc_url: '${rpcUrl}'\nwebsocket_url: ''\nkeypair_path: '${signer}'\ncommitment: confirmed\n`,
      { mode: 0o600 },
    );
    if (run(["solana", "genesis-hash", "-C", cfg]).stdout.trim() !== plan.genesis)
      throw new PlanRefused("the RPC is not the cluster this plan was prepared on: nothing sent");
    if (run(["solana", "address", "-C", cfg, "--keypair", signer]).stdout.trim() !== plan.payer)
      throw new PlanRefused("SIGNER is not the plan's payer: nothing sent");
    const now = (await readChainTime(rpc)).unixTimestamp;
    if (now > BigInt(plan.not_after))
      throw new PlanRefused("the plan's NOT_AFTER time has passed: prepare a new batch");
    await replayCheck(rpc, plan);
    await fundingCheck(rpc, plan);
    const { value: held } = await rpc.getBalance(address(plan.payer), { commitment: "finalized" }).send();
    if (BigInt(held) < BigInt(plan.needed_lamports) + BigInt(plan.rent_min_lamports))
      throw new PlanRefused(
        `the payer holds ${held} lamports, below the batch's need and its own minimum: nothing sent`,
      );
    await checkUsdc(rpc, plan, o.env);
    const failed: string[] = [];
    let sent = 0;
    for (const l of plan.lines) {
      const sol = ["solana", "transfer", "-C", cfg, "--keypair", signer, "--from", signer, "--fee-payer", signer];
      const argv =
        l.asset === "usdc"
          ? usdcArgv(cfg, signer, plan, l)
          : [...sol, "--allow-unfunded-recipient", "--with-memo", l.memo, l.wallet, solOf(BigInt(l.lamports))];
      if (run(argv).status === 0) sent += 1;
      else
        failed.push(
          `${l.idx} ${l.wallet} ${l.asset === "usdc" ? `${usdcOf(BigInt(l.units))} USDC` : `${solOf(BigInt(l.lamports))} SOL`}`,
        );
    }
    print(`Sent ${sent} of ${plan.lines.length} line(s) of ${plan.program} batch ${plan.batch}.`);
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

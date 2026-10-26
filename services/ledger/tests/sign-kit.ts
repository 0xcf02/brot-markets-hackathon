/**
 * Purpose: what the signer tests share (Sprint 31's fix rounds), no cluster: a funded, approved and written BD batch
 *          (SOL and, when asked, the fixed pay in USDC) whose plan text the signer is given; a fake CLI that answers the
 *          genesis hash and the signer's address, lands each send on the fake chain under its memo (so the replay guard
 *          sees it) and prints its signature, records every send's argv, and can fail with an error that quotes a keyed
 *          URL or be interrupted mid-run; and `sign`, the signer run on a plan text (its SHA-256 recomputed, as a person
 *          would copy it; the approved digest the plan's own unless said) with a checked environment, a lock directory
 *          of its own unless one is shared, and the typed confirmation given. Never a real key, RPC or CLI.
 * Version: 0.2.0 (the second fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { afterAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { signPlan, type Runner } from "../../../scripts/payouts/sign";
import { payoutDomain } from "../src/domains";
import { planDigest, sha256Of } from "../src/payouts/plan-file";
import { PROGRAMS } from "../src/payouts/programs";
import { TOKEN_PROGRAM } from "../src/payouts/usdc";
import { openDomain } from "../src/store";
import { AT, GENESIS, MINT, OPS, PayerChain, SOL, tokenAccountBytes, USDC } from "./kit";
import { preparer, RENT, statement, usdcChain } from "./payout-kit";

export const [BD1, BD2] = [AT("a"), AT("b")];
export const FIXED = 1_000n * USDC;
export const SIGNER = "/home/person/ops.json";
export const ENV = { SIGNER, PAYOUTS_RPC_URL: "https://rpc.test/", PAYOUTS_USDC_MINT: MINT };
export const NOW = 1_800_000_000;
const root = mkdtempSync(join(tmpdir(), "brot-sign-locks-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let dirs = 0;

/** A new lock directory: another signing machine. */
export const newLockDir = () => join(root, `machine-${(dirs += 1)}`);

/** A written BD batch on `chain`: two SOL lines, and the fixed pay in USDC when `usdc`. */
export async function writtenBatch(usdc = false) {
  const u = usdc ? await usdcChain() : null;
  const chain = u?.chain ?? new PayerChain();
  const ledger = openDomain(":memory:", payoutDomain("bd"));
  const lines: [string, bigint, bigint?][] = usdc
    ? [[BD1, SOL, FIXED]]
    : [
        [BD1, SOL],
        [BD2, SOL / 2n],
      ];
  const prepare = preparer(chain, ledger, PROGRAMS.bd, statement("bd", lines), OPS, {
    ...{ now: NOW, usdcMint: usdc ? MINT : null },
  });
  const dry = await prepare(true);
  chain.multisigTransfer(OPS, dry.plan.funding.requested, "brot-funding:bd:1");
  chain.balances.set(OPS, { lamports: dry.plan.funding.requested + RENT });
  if (u !== null) {
    chain.multisigTokenTransfer(u.vault, u.source, FIXED, "brot-funding:bd:1");
    chain.balances.set(u.source, { lamports: 1n, owner: TOKEN_PROGRAM, data: tokenAccountBytes(MINT, OPS, FIXED) });
  }
  const real = await prepare(false, planDigest(dry.plan));
  return { chain, ledger, text: real.file!.text, source: u?.source ?? null };
}

const after = (argv: readonly string[], flag: string) => argv[argv.indexOf(flag) + 1]!;
const lamportsOf = (sol: string) => BigInt(sol.replace(".", ""));

/** The CLI as the signer calls it: the cluster, the signer's address, and each send landed on `chain` and recorded. */
export function fakeCli(
  chain: PayerChain | null,
  o: { genesis?: string; payer?: string; failWith?: string; interruptAt?: number } = {},
) {
  const calls: string[][] = [];
  const run: Runner = (argv) => {
    if (argv[1] === "genesis-hash") return { status: 0, stdout: `${o.genesis ?? GENESIS}\n`, stderr: "" };
    if (argv[1] === "address") return { status: 0, stdout: `${o.payer ?? OPS}\n`, stderr: "" };
    calls.push([...argv]);
    if (o.interruptAt === calls.length) throw new Error("interrupted");
    if (o.failWith !== undefined) return { status: 1, stdout: "", stderr: `progress\n${o.failWith}\n` };
    const memo = after(argv, "--with-memo");
    const signature =
      chain === null
        ? "5".repeat(88)
        : argv[0] === "spl-token"
          ? chain.tokenTransfer(OPS, after(argv, "--from"), AT("d"), argv.at(-1)!, FIXED, memo)
          : chain.transfer(OPS, argv.at(-2)!, lamportsOf(argv.at(-1)!), memo);
    return { status: 0, stdout: `\nSignature: ${signature}\n`, stderr: "" };
  };
  return { run, calls };
}

/** The signer on `text`, given its own SHA-256 (or `sha256`), with `env`, a lock directory and the typed confirmation. */
export function sign(
  chain: PayerChain,
  text: string,
  o: {
    env?: Record<string, string>;
    sha256?: string;
    approved?: string;
    cli?: ReturnType<typeof fakeCli>;
    lockDir?: string;
    confirm?: (question: string) => Promise<string> | string;
    print?: (line: string) => void;
  } = {},
) {
  const cli = o.cli ?? fakeCli(chain);
  const approved = o.approved ?? (JSON.parse(text) as { lines_digest: string }).lines_digest;
  const result = signPlan({
    argv: ["--plan", "/plans/bd-batch-1.json", "--sha256", o.sha256 ?? sha256Of(text), "--approved", approved],
    ...{ env: o.env ?? ENV, read: (path: string) => (path === "/plans/bd-batch-1.json" ? text : ""), run: cli.run },
    ...{ rpcOf: () => chain.rpc(), print: o.print ?? (() => undefined), lockDir: o.lockDir ?? newLockDir() },
    ...{ confirm: o.confirm ?? (() => "send bd 1"), confirmWait: async () => undefined },
  });
  return { result, calls: cli.calls };
}

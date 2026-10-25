/**
 * Purpose: what the signer tests share (Sprint 31's fix round), no cluster: a funded, approved and written BD batch
 *          (SOL and, when asked, the fixed pay in USDC) whose plan text the signer is given; a fake CLI that answers the
 *          genesis hash and the signer's address and records every other call's argv; and `sign`, the signer run on a
 *          plan text (its SHA-256 recomputed, as a person would copy it) with a checked environment. Never a real key,
 *          RPC or CLI.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { signPlan, type Runner } from "../../../scripts/payouts/sign";
import { payoutDomain } from "../src/domains";
import { planDigest, sha256Of } from "../src/payouts/plan-file";
import { PROGRAMS } from "../src/payouts/programs";
import { openDomain } from "../src/store";
import { AT, GENESIS, MINT, OPS, PayerChain, SOL, tokenAccountBytes, USDC } from "./kit";
import { preparer, RENT, statement, usdcChain } from "./payout-kit";
import { TOKEN_PROGRAM } from "../src/payouts/usdc";

export const [BD1, BD2] = [AT("a"), AT("b")];
export const FIXED = 1_000n * USDC;
export const SIGNER = "/home/person/ops.json";
export const ENV = { SIGNER, PAYOUTS_RPC_URL: "https://rpc.test/", PAYOUTS_USDC_MINT: MINT };
const NOW = 1_800_000_000;

/** A written BD batch on `chain`: two SOL lines, and the fixed pay in USDC when `usdc`. */
export async function writtenBatch(usdc = false) {
  const u = usdc ? await usdcChain() : null;
  const chain = u?.chain ?? new PayerChain();
  const ledger = openDomain(":memory:", payoutDomain("bd"));
  const earned = statement(
    "bd",
    usdc
      ? [[BD1, SOL, FIXED]]
      : [
          [BD1, SOL],
          [BD2, SOL / 2n],
        ],
  );
  const prepare = preparer(chain, ledger, PROGRAMS.bd, earned, OPS, { now: NOW, usdcMint: usdc ? MINT : null });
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

/** The CLI as the signer calls it: the genesis hash, the signer's address, and every send recorded. */
export function fakeCli(genesis = GENESIS, payer = OPS) {
  const calls: string[][] = [];
  const run: Runner = (argv) => {
    if (argv[1] === "genesis-hash") return { status: 0, stdout: `${genesis}\n` };
    if (argv[1] === "address") return { status: 0, stdout: `${payer}\n` };
    calls.push([...argv]);
    return { status: 0, stdout: "" };
  };
  return { run, calls };
}

/** The signer on `text`, given its own SHA-256 (or `sha256`), with `env` and the fake CLI. */
export function sign(
  chain: PayerChain,
  text: string,
  o: { env?: Record<string, string>; sha256?: string; cli?: ReturnType<typeof fakeCli> } = {},
) {
  const cli = o.cli ?? fakeCli();
  const result = signPlan({
    ...{ argv: ["--plan", "/plans/bd-batch-1.json", "--sha256", o.sha256 ?? sha256Of(text)], env: o.env ?? ENV },
    ...{ read: (path: string) => (path === "/plans/bd-batch-1.json" ? text : ""), run: cli.run },
    ...{ rpcOf: () => chain.rpc(), print: () => undefined },
  });
  return { result, calls: cli.calls };
}


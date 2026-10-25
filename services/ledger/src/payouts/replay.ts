/**
 * Purpose: the signer's replay guard (Sprint 31's fix round, the red team's replay finding): before any send, the
 *          payer's own signatures at `finalized`, newest first, page by page, back to the slot the plan was prepared at
 *          (none older can carry this batch's memo); each successful transaction read, and every memo under the
 *          program's prefix in it looked at. The plan is refused when one names this batch or a later one, or is
 *          malformed (its batch cannot be told): the batch already ran, in part or whole, or a newer one did, and a
 *          second run could pay twice. A memo of an older batch is allowed. A transaction the node does not return, or
 *          cannot return in a version this client reads, refuses the plan too: what cannot be read cannot be ruled out.
 *          The three transfer programs share one operations wallet, so each prefix is told apart exactly
 *          (`brot-bd:` is never `brot-sponsor-bd:`). And the funding guard: the batch's own funding transfers, read back
 *          on-chain, from the multisig vault, covering what the batch needs in SOL and, for the BD's fixed pay, in USDC
 *          of the plan's mint (decision D); each signature counted once. Reads only.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { address, signature as toSignature, type Signature } from "@solana/kit";
import type { RpcTransaction, SolanaRpc } from "@brot/sdk/read";

import { isFailed, isUnreadable, readTransaction } from "../../../indexer/src/read-tx";
import { landingsOf, memosOf, underPrefix } from "./landed";
import { PlanRefused, type CheckedPlan } from "./plan-check";
import { parseMemo, PROGRAMS } from "./programs";

/** Reads the payer's history back to the plan's slot; throws `PlanRefused` on a memo of this batch or a later one. */
export async function replayCheck(
  rpc: SolanaRpc,
  plan: CheckedPlan,
  options: { timeoutMs?: number; pageSize?: number } = {},
): Promise<{ read: number }> {
  const program = PROGRAMS[plan.program];
  const [timeoutMs, limit, floor] = [options.timeoutMs ?? 20_000, options.pageSize ?? 1_000, BigInt(plan.prepare_slot)];
  let before: Signature | undefined;
  let read = 0;
  for (;;) {
    const page = await rpc
      .getSignaturesForAddress(address(plan.payer), { limit, commitment: "finalized", ...(before ? { before } : {}) })
      .send({ abortSignal: AbortSignal.timeout(timeoutMs) });
    if (page.length === 0) return { read };
    for (const s of page) {
      if (BigInt(s.slot) < floor) return { read };
      if (s.err !== null) continue;
      const tx = await readTransaction(rpc, s.signature, timeoutMs);
      if (tx === null || isUnreadable(tx) || isFailed(tx))
        throw new PlanRefused(
          `the payer's transaction ${s.signature} could not be read, so a replay cannot be ruled out: nothing sent`,
        );
      read += 1;
      for (const memo of memosOf(tx as RpcTransaction).filter((m) => underPrefix(program, m))) {
        const named = parseMemo(program, memo);
        if (named === null || named.batch >= plan.batch)
          throw new PlanRefused(
            `${s.signature} already carries a memo of ${named === null ? "an unknown batch" : `batch ${named.batch}`}: ` +
              `this plan or a newer one has run; record it, never sign this plan again`,
          );
      }
    }
    before = toSignature(page[page.length - 1]!.signature);
  }
}

/**
 * The batch's own funding, read back on-chain: each signature the plan names must hold transfers from the multisig
 * vault to the payer under `brot-funding:<program>:<batch>`, and together they must cover what the batch needs, so
 * the signer never spends another batch's funding sitting in a shared operations wallet.
 */
export async function fundingCheck(
  rpc: SolanaRpc,
  plan: CheckedPlan,
  timeoutMs = 20_000,
): Promise<{ sol: bigint; usdc: bigint }> {
  const program = PROGRAMS[plan.program];
  const mint = plan.usdc?.mint ?? null;
  const fromVault = async (signatures: readonly string[], asset: "sol" | "usdc") => {
    let total = 0n;
    for (const signature of new Set(signatures)) {
      const tx = await readTransaction(rpc, signature, timeoutMs);
      if (tx === null || isUnreadable(tx) || isFailed(tx))
        throw new PlanRefused(`the funding ${signature} could not be read: nothing sent`);
      total += landingsOf(tx as RpcTransaction, plan.payer, program, mint)
        .fundings.filter((l) => l.wallet === plan.multisig && l.batch === plan.batch && l.asset === asset)
        .reduce((s, l) => s + l.lamports, 0n);
    }
    return total;
  };
  const sol = await fromVault(
    plan.fundings.map((f) => f.signature),
    "sol",
  );
  if (sol < BigInt(plan.needed_lamports))
    throw new PlanRefused(
      `the multisig's funding of this batch is ${sol} lamports, below ${plan.needed_lamports}: nothing sent`,
    );
  const usdc =
    plan.usdc === undefined
      ? 0n
      : await fromVault(
          plan.usdc.fundings.map((f) => f.signature),
          "usdc",
        );
  if (plan.usdc !== undefined && usdc < BigInt(plan.usdc.total_units))
    throw new PlanRefused(
      `the multisig's USDC funding of this batch is ${usdc} units, below ${plan.usdc.total_units}: nothing sent`,
    );
  return { sol, usdc };
}

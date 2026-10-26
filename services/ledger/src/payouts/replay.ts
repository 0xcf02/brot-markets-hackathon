/**
 * Purpose: the signer's replay guard (Sprint 31's fix rounds, the red team's replay findings): before any send, the
 *          payer's own signatures at `confirmed` (the second round: a send that landed seconds ago is seen before it is
 *          finalized), newest first, page by page, back to the slot the plan was prepared at, and for a plan with the
 *          BD's fixed pay its USDC account's own (a USDC funding never names the payer); each successful transaction
 *          read, and every memo of this program in it looked at. The plan is refused when, since its prepare slot, one
 *          carries a line memo of the program, whatever its batch (this one or a later one: it has run; an older one:
 *          a cancelled batch was signed late, so its lines, owed again here, would be paid twice; a malformed one: its
 *          batch cannot be told), or a funding memo of a later batch (`brot-funding:<program>:<later>`: a newer batch
 *          supersedes this plan). A transaction the node does not return, or cannot return in a version this client
 *          reads, refuses the plan too: what cannot be read cannot be ruled out. The three transfer programs share one
 *          operations wallet, so each prefix is told apart exactly (`brot-bd:` is never `brot-sponsor-bd:`). And the
 *          funding guard: the batch's own funding transfers, read back at `confirmed`, from the multisig vault, covering
 *          what the batch needs in SOL and, for the BD's fixed pay, in USDC of the plan's mint (decision D); each
 *          signature counted once. Reads only.
 * Version: 0.2.0 (the second fix round: `confirmed`, superseded plans, the USDC account's history)
 * Sprint:  31 (the payout pipeline)
 */
import { address, signature as toSignature, type Signature } from "@solana/kit";
import type { RpcTransaction, SolanaRpc } from "@brot/sdk/read";

import { isFailed, isUnreadable, readTransaction } from "../../../indexer/src/read-tx";
import { landingsOf, memosOf, underPrefix } from "./landed";
import { PlanRefused, type CheckedPlan } from "./plan-check";
import { parseFundingMemo, parseMemo, PROGRAMS, type PayoutProgram } from "./programs";

const COMMITMENT = "confirmed" as const;

/** Why a memo seen since the plan was prepared refuses it, or null when it does not. */
function refusalOf(program: PayoutProgram, plan: CheckedPlan, memo: string): string | null {
  if (underPrefix(program, memo)) {
    const named = parseMemo(program, memo);
    if (named === null) return "a line memo of an unknown batch";
    if (named.batch >= plan.batch) return `a line memo of batch ${named.batch}: this plan or a newer one has run`;
    return `a line memo of the older batch ${named.batch}, sent after this plan was prepared: its lines are owed again here`;
  }
  const funded = parseFundingMemo(program, memo);
  return funded !== null && funded > plan.batch
    ? `the funding of the later batch ${funded}: this plan is superseded`
    : null;
}

/** One address's signatures back to the plan's prepare slot, each transaction's memos checked. */
async function guard(rpc: SolanaRpc, plan: CheckedPlan, at: string, o: { timeoutMs: number; pageSize: number }) {
  const program = PROGRAMS[plan.program];
  const floor = BigInt(plan.prepare_slot);
  let before: Signature | undefined;
  let read = 0;
  for (;;) {
    const page = await rpc
      .getSignaturesForAddress(address(at), {
        limit: o.pageSize,
        commitment: COMMITMENT,
        ...(before ? { before } : {}),
      })
      .send({ abortSignal: AbortSignal.timeout(o.timeoutMs) });
    if (page.length === 0) return read;
    for (const s of page) {
      if (BigInt(s.slot) < floor) return read;
      if (s.err !== null) continue;
      const tx = await readTransaction(rpc, s.signature, o.timeoutMs, COMMITMENT);
      if (tx === null || isUnreadable(tx) || isFailed(tx))
        throw new PlanRefused(
          `the payer's transaction ${s.signature} could not be read, so a replay cannot be ruled out: nothing sent`,
        );
      read += 1;
      for (const memo of memosOf(tx as RpcTransaction)) {
        const why = refusalOf(program, plan, memo);
        if (why !== null)
          throw new PlanRefused(`${s.signature} carries ${why}; record it, never sign this plan again: nothing sent`);
      }
    }
    before = toSignature(page[page.length - 1]!.signature);
  }
}

/** Reads the payer's history (and its USDC account's) back to the plan's slot; throws `PlanRefused` on a memo above. */
export async function replayCheck(
  rpc: SolanaRpc,
  plan: CheckedPlan,
  options: { timeoutMs?: number; pageSize?: number } = {},
): Promise<{ read: number }> {
  const o = { timeoutMs: options.timeoutMs ?? 20_000, pageSize: options.pageSize ?? 1_000 };
  let read = await guard(rpc, plan, plan.payer, o);
  if (plan.usdc !== undefined) read += await guard(rpc, plan, plan.usdc.source, o);
  return { read };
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
      const tx = await readTransaction(rpc, signature, timeoutMs, COMMITMENT);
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

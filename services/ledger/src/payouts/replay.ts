/**
 * Purpose: the signer's replay guard (Sprint 31's fix rounds, the red team's replay findings): before any send, the
 *          payer's own signatures at `confirmed` (the second round: a send that landed seconds ago is seen before it is
 *          finalized), newest first, page by page, back to the slot the plan was prepared at, and for a plan with the
 *          BD's fixed pay its USDC account's own (a USDC funding never names the payer); each successful transaction
 *          read. The plan is refused when, since its prepare slot, a transaction the payer signed carries a line memo
 *          of the program, whatever its batch (this one or a later one: it has run; an older one: a cancelled batch was
 *          signed late, so its lines, owed again here, would be paid twice; a malformed one: its batch cannot be told),
 *          or a transaction moves the multisig vault's funding of a later batch to the payer
 *          (`brot-funding:<program>:<later>`: a newer batch supersedes this plan). Since the third round only the
 *          payer's and the vault's own acts count: a stranger's memo in a transaction touching the payer never blocks
 *          a plan. A transaction the node does not return, or cannot return in a version this client
 *          reads, refuses the plan too: what cannot be read cannot be ruled out. Since the fourth round a failed read
 *          (a 429, a timeout, no record yet) is retried with a doubling wait, a few times and 3.5 s at most, before it
 *          refuses, naming the signature, so a flood of dust delays a signer, never stops it for long or skips a read. The three transfer programs share one
 *          operations wallet, so each prefix is told apart exactly (`brot-bd:` is never `brot-sponsor-bd:`). And the
 *          funding guard: the batch's own funding transfers, read back at `confirmed`, from the multisig vault, covering
 *          what the batch needs in SOL and, for the BD's fixed pay, in USDC of the plan's mint (decision D); each
 *          signature counted once. Reads only.
 * Version: 0.3.1 (the fourth round: bounded retries; 0.3.0, only the payer's and the vault's acts count; 0.2.0:
 *          `confirmed`, superseded plans, the USDC account's history)
 * Sprint:  31 (the payout pipeline)
 */
import { address, signature as toSignature, type Signature } from "@solana/kit";
import { accountKeysOf, type RpcTransaction, type SolanaRpc } from "@brot/sdk/read";

import { isFailed, isUnreadable, readTransaction } from "../../../indexer/src/read-tx";
import { landingsOf, memosOf, underPrefix } from "./landed";
import { PlanRefused, type CheckedPlan } from "./plan-check";
import { parseMemo, PROGRAMS, type PayoutProgram } from "./programs";

const COMMITMENT = "confirmed" as const;

/** Why a line memo of the program, in a transaction the payer signed, refuses the plan. */
function lineRefusal(program: PayoutProgram, plan: CheckedPlan, memo: string): string {
  const named = parseMemo(program, memo);
  if (named === null) return "a line memo of an unknown batch";
  if (named.batch >= plan.batch) return `a line memo of batch ${named.batch}: this plan or a newer one has run`;
  return `a line memo of the older batch ${named.batch}, sent after this plan was prepared: its lines are owed again here`;
}

/** The addresses that signed `tx`: the first `numRequiredSignatures` keys; null when the node did not say. */
function signersOf(tx: RpcTransaction): string[] | null {
  const header = (tx.transaction.message as { header?: { numRequiredSignatures?: number | bigint } }).header;
  if (header?.numRequiredSignatures === undefined) return null;
  return accountKeysOf(tx).slice(0, Number(header.numRequiredSignatures));
}

/**
 * Why `tx` refuses the plan, or null. Only what the payer or the multisig did counts (the third round): a line memo in
 * a transaction the payer signed, and a later batch's funding memo with a transfer from the multisig vault to the
 * payer in the same transaction. A stranger's transaction touching the payer, whatever its memo, is ignored.
 */
function refusalOf(program: PayoutProgram, plan: CheckedPlan, tx: RpcTransaction): string | null {
  const signers = signersOf(tx);
  if (signers === null) return "a transaction whose signers the node did not give";
  if (signers.includes(plan.payer)) {
    const line = memosOf(tx).find((m) => underPrefix(program, m));
    if (line !== undefined) return lineRefusal(program, plan, line);
  }
  const later = landingsOf(tx, plan.payer, program, plan.usdc?.mint ?? null).fundings.find(
    (f) => f.wallet === plan.multisig && f.batch > plan.batch,
  );
  return later ? `the multisig's funding of the later batch ${later.batch}: this plan is superseded` : null;
}

/** How a failed read is retried: a few attempts, a doubling wait, a capped total (the fourth round). */
export type Retry = { attempts: number; firstWaitMs: number; wait: (ms: number) => Promise<void> };
export const RETRY: Retry = { attempts: 4, firstWaitMs: 500, wait: (ms) => Bun.sleep(ms) };

/**
 * One transaction read, retried while the node fails (a 429, a timeout) or has no record yet, at most
 * `attempts` times, waiting 0.5, 1 then 2 s (3.5 s in all by default). Fail closed: a transaction that cannot be read
 * after the retries, or that the node cannot return in a version this client reads, refuses the plan, by its signature.
 */
async function readOrRefuse(rpc: SolanaRpc, signature: string, timeoutMs: number, retry: Retry) {
  let why = "the node has no record of it";
  for (let attempt = 1; attempt <= retry.attempts; attempt += 1) {
    const tx = await readTransaction(rpc, signature, timeoutMs, COMMITMENT);
    if (tx !== null && isUnreadable(tx)) {
      why = "the node cannot return it in a version this client reads";
      break;
    }
    if (tx !== null && !isFailed(tx)) return tx as RpcTransaction;
    why = tx === null ? "the node has no record of it" : `the read failed (${tx.failed})`;
    if (attempt < retry.attempts) await retry.wait(retry.firstWaitMs * 2 ** (attempt - 1));
  }
  throw new PlanRefused(
    `the payer's transaction ${signature} could not be read (${why}, ${retry.attempts} attempts), so a replay ` +
      "cannot be ruled out: nothing sent; run it again later",
  );
}

/** One address's signatures back to the plan's prepare slot, each transaction's memos checked. */
async function guard(
  rpc: SolanaRpc,
  plan: CheckedPlan,
  at: string,
  o: { timeoutMs: number; pageSize: number; retry: Retry },
) {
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
      const tx = await readOrRefuse(rpc, s.signature, o.timeoutMs, o.retry);
      read += 1;
      const why = refusalOf(program, plan, tx);
      if (why !== null)
        throw new PlanRefused(`${s.signature} carries ${why}; record it, never sign this plan again: nothing sent`);
    }
    before = toSignature(page[page.length - 1]!.signature);
  }
}

/** Reads the payer's history (and its USDC account's) back to the plan's slot; throws `PlanRefused` on a memo above. */
export async function replayCheck(
  rpc: SolanaRpc,
  plan: CheckedPlan,
  options: { timeoutMs?: number; pageSize?: number; retry?: Retry } = {},
): Promise<{ read: number }> {
  const o = { timeoutMs: options.timeoutMs ?? 20_000, pageSize: options.pageSize ?? 1_000, retry: options.retry ?? RETRY };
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

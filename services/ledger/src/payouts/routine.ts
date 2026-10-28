/**
 * Purpose: the weekly payout pipeline's two steps for one program (Sprint 31), as the referral routine's
 *          (services/indexer/src/referral/routine.ts), as functions the commands in scripts/payouts/ call and the tests
 *          drive. Prepare: sync the ledger with what the payer's history shows landed (its lines and its fundings,
 *          landed.ts), plan the batch from the program's statement (plan.ts) with the injected credit check; a dry run
 *          stops there and prints the batch, its funding and the digest of its lines, which is how the batch is
 *          approved and funded. The real prepare must be given that digest (`approved`) and refuses any other, builds
 *          the plan file (plan-file.ts: data, checked as the signer will check it, plan-check.ts), hands the files to the
 *          caller to write first (`persist`, mode 0600), then records the batch with the file's SHA-256 (write.ts), and
 *          removes the files if that fails, so no open batch is left without its signing file. Only the configured
 *          multisig vault's fundings count, in SOL and, for the BD's fixed pay, in USDC of the cluster's mint. Record: sync again, so each landing and funding is recorded by its signature; then, if
 *          asked, give up what is left of a batch, only for the payer that batch was prepared for. Neither holds a key
 *          nor signs anything, and no text it writes is ever run.
 * Version: 0.1.0 (the fix round: the plan as data, the approved digest, the plan's SHA-256)
 * Sprint:  31 (the payout pipeline)
 */
import type { SolanaRpc } from "@brot/sdk/read";

import type { CreditCheck } from "../../../indexer/src/referral/credit";
import type { Store } from "../store";
import type { EarnedFile } from "./earned";
import { scanLandings, type ScanReport } from "./landed";
import { batchPayer, batchStatus, cancelBatch } from "./ledger";
import { BatchRefused, planBatch, type Plan } from "./plan";
import { checkPlan } from "./plan-check";
import { planDigest, planFile, planFileName, sha256Of } from "./plan-file";
import type { PayoutProgram } from "./programs";
import { batchSummary } from "./summary";
import { fundingShortfall, writeBatch } from "./write";

export type SigningFile = { name: string; text: string; mode: number; sha256: string };
export type Prepared = { plan: Plan; summary: string; file: SigningFile | null; written: boolean; scan: ScanReport };

export const summaryName = (plan: Plan) => `${plan.program.name}-batch-${plan.batch}.txt`;

/** Syncs, plans and, unless `dryRun`, writes (pass a throwaway ledger copy then: the scan writes). */
export async function prepareBatch(o: {
  rpc: SolanaRpc;
  ledger: Store;
  program: PayoutProgram;
  earned: EarnedFile;
  payer: string;
  dryRun: boolean;
  now: number;
  /** The multisig vault whose fundings count; any other sender's are kept and never counted. */
  multisig: string;
  /** What the payer's other programs' open batches still need, in SOL and in USDC. */
  othersOutstanding?: bigint;
  othersOutstandingUsdc?: bigint;
  /** The cluster's USDC mint (config.ts, by the genesis hash), for the BD's fixed pay; null when none applies. */
  usdcMint?: string | null;
  /** The dry run's digest of the lines, required to write. */
  approved?: string;
  validSeconds?: number;
  timeoutMs?: number;
  canCredit?: CreditCheck;
  /** Writes the batch's files before the batch is recorded; returns how to remove them if the record fails. */
  persist?: (files: { name: string; text: string }[]) => () => void;
}): Promise<Prepared> {
  const timeoutMs = o.timeoutMs ?? 20_000;
  const usdcMint = o.usdcMint ?? null;
  const scan = await scanLandings(o.rpc, o.ledger, o.program, o.payer, { timeoutMs, multisig: o.multisig, usdcMint });
  if (scan.stoppedAt !== null)
    throw new BatchRefused(`the node has not returned ${scan.stoppedAt} yet: run it again later`);
  const options = { timeoutMs, canCredit: o.canCredit, now: o.now, validSeconds: o.validSeconds };
  const plan = await planBatch(o.rpc, o.ledger, o.program, o.earned, o.payer, {
    ...{ ...options, multisig: o.multisig, usdcMint },
    ...{ othersOutstanding: o.othersOutstanding, othersOutstandingUsdc: o.othersOutstandingUsdc },
  });
  const digest = plan.send.length > 0 ? planDigest(plan) : null;
  if (o.dryRun || plan.send.length + plan.carried.length + plan.held.length === 0)
    return { plan, summary: batchSummary(plan, o.dryRun, scan, digest, null), file: null, written: false, scan };
  if (digest !== null && o.approved !== digest)
    throw new BatchRefused(
      `the lines are not the ones approved (${o.approved ?? "none given"}): run the dry run again and approve ${digest}`,
    );
  const short = plan.send.length > 0 ? fundingShortfall(plan) : null;
  if (short !== null) throw new BatchRefused(short); // unfunded: no plan file is built, nothing is written
  let file: SigningFile | null = null;
  if (plan.send.length > 0) {
    const text = planFile(plan);
    checkPlan(JSON.parse(text)); // what the signer will refuse is refused here first
    file = { name: planFileName(plan), text, mode: 0o600, sha256: sha256Of(text) };
  }
  const summary = batchSummary(plan, false, scan, digest, file);
  // The files first, then the batch: a failed write leaves no open batch without its signing file.
  const undo = o.persist?.([{ name: summaryName(plan), text: summary }, ...(file ? [file] : [])]);
  try {
    const written = writeBatch(o.ledger, plan, o.now, file?.sha256 ?? "", file?.text ?? null);
    return { plan, summary, file: written ? file : null, written, scan };
  } catch (error) {
    undo?.();
    throw error;
  }
}

/** Records every landing and funding; then cancels what is left of `cancel`, scanned from that batch's own payer. */
export async function recordPayouts(o: {
  rpc: SolanaRpc;
  ledger: Store;
  program: PayoutProgram;
  payer: string;
  multisig: string;
  usdcMint?: string | null;
  cancel?: number;
  timeoutMs?: number;
}): Promise<{ scan: ScanReport; cancelled: number; status: ReturnType<typeof batchStatus> }> {
  if (o.cancel !== undefined) {
    const owner = batchPayer(o.ledger, o.cancel);
    if (owner === null) throw new BatchRefused(`this ledger prepared no batch ${o.cancel}`);
    if (owner !== o.payer)
      throw new BatchRefused(
        `batch ${o.cancel} was prepared for ${owner}, not ${o.payer}: cancel with --payer ${owner}`,
      );
  }
  const scan = await scanLandings(o.rpc, o.ledger, o.program, o.payer, {
    timeoutMs: o.timeoutMs ?? 20_000,
    multisig: o.multisig,
    usdcMint: o.usdcMint ?? null,
  });
  if (o.cancel !== undefined && scan.stoppedAt !== null)
    throw new BatchRefused(`the node has not returned ${scan.stoppedAt} yet: record again before cancelling`);
  const cancelled = o.cancel === undefined ? 0 : cancelBatch(o.ledger, o.cancel);
  return { scan, cancelled, status: batchStatus(o.ledger) };
}

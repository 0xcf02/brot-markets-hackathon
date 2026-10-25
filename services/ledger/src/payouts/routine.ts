/**
 * Purpose: the weekly payout pipeline's two steps for one program (Sprint 31), as the referral routine's
 *          (services/indexer/src/referral/routine.ts), as functions the commands in scripts/payouts/ call and the tests
 *          drive. Prepare: sync the ledger with what the payer's history shows landed (its lines and its fundings,
 *          landed.ts), plan the batch from the program's statement (plan.ts) with the injected credit check, let the
 *          caller refuse the plan before anything is committed (`beforeWrite`: a stale signing file), then, unless a dry
 *          run, write it (write.ts) and its signing file: Bash for a transfer program (script.ts), JSON for the voucher
 *          batches (voucher-file.ts). The dry run is how a batch is approved and funded first: its summary names the
 *          funding the multisig sends. Record: sync again, so each landing and funding is recorded by its signature;
 *          then, if asked, give up what is left of a batch, only for the payer that batch was prepared for. Neither
 *          holds a key nor signs anything.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import type { SolanaRpc } from "@brot/sdk/read";

import type { CreditCheck } from "../../../indexer/src/referral/credit";
import type { Store } from "../store";
import type { EarnedFile } from "./earned";
import { scanLandings, type ScanReport } from "./landed";
import { batchPayer, batchStatus, cancelBatch } from "./ledger";
import { BatchRefused, planBatch, type Plan } from "./plan";
import type { PayoutProgram } from "./programs";
import { signingScript, scriptName } from "./script";
import { batchSummary } from "./summary";
import { voucherFile, voucherFileName } from "./voucher-file";
import { writeBatch } from "./write";

export type SigningFile = { name: string; text: string; mode: number };
export type Prepared = { plan: Plan; summary: string; file: SigningFile | null; written: boolean; scan: ScanReport };

export const summaryName = (plan: Plan) => `${plan.program.name}-batch-${plan.batch}.txt`;

/** The batch's signing file, by the program's kind. */
const fileOf = (plan: Plan): SigningFile =>
  plan.program.kind === "voucher"
    ? { name: voucherFileName(plan), text: voucherFile(plan), mode: 0o640 }
    : { name: scriptName(plan), text: signingScript(plan), mode: 0o750 };

/** Syncs, plans and, unless `dryRun`, writes (pass a throwaway ledger copy then: the scan writes). */
export async function prepareBatch(o: {
  rpc: SolanaRpc;
  ledger: Store;
  program: PayoutProgram;
  earned: EarnedFile;
  payer: string;
  dryRun: boolean;
  now: number;
  timeoutMs?: number;
  canCredit?: CreditCheck;
  beforeWrite?: (plan: Plan, names: string[]) => void;
}): Promise<Prepared> {
  const timeoutMs = o.timeoutMs ?? 20_000;
  const scan = await scanLandings(o.rpc, o.ledger, o.program, o.payer, { timeoutMs });
  if (scan.stoppedAt !== null)
    throw new BatchRefused(`the node has not returned ${scan.stoppedAt} yet: run it again later`);
  const plan = await planBatch(o.rpc, o.ledger, o.program, o.earned, o.payer, { timeoutMs, canCredit: o.canCredit });
  const file = plan.send.length > 0 ? fileOf(plan) : null;
  if (!o.dryRun) o.beforeWrite?.(plan, [summaryName(plan), ...(file ? [file.name] : [])]);
  const written = !o.dryRun && writeBatch(o.ledger, plan, o.now);
  return { plan, summary: batchSummary(plan, o.dryRun, scan), file: written ? file : null, written, scan };
}

/** Records every landing and funding; then cancels what is left of `cancel`, scanned from that batch's own payer. */
export async function recordPayouts(o: {
  rpc: SolanaRpc;
  ledger: Store;
  program: PayoutProgram;
  payer: string;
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
  const scan = await scanLandings(o.rpc, o.ledger, o.program, o.payer, { timeoutMs: o.timeoutMs ?? 20_000 });
  if (o.cancel !== undefined && scan.stoppedAt !== null)
    throw new BatchRefused(`the node has not returned ${scan.stoppedAt} yet: record again before cancelling`);
  const cancelled = o.cancel === undefined ? 0 : cancelBatch(o.ledger, o.cancel);
  return { scan, cancelled, status: batchStatus(o.ledger) };
}

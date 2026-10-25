/**
 * Purpose: the signing file of a voucher batch (Sprint 31; spec 1.0 §5.8, §9.3; flows §3.10): the vouchers the voucher
 *          authority loads this week, one per line (the baker, the lamports, the nonce, the voucher's account
 *          `["voucher", baker, nonce]` and the line's memo `brot-voucher:<batch>:<index>`), as JSON for the team panel
 *          (Sprint 33), where the voucher authority's own wallet signs each `voucher_load` with its memo, built and
 *          simulated by the SDK (A-3). The CLI cannot build `voucher_load`, so there is no Bash file here; and until
 *          Sprint 27 fills the instruction (a stub refused with `InstructionNotBuilt`), the file can be prepared and
 *          checked but not signed. It carries the cluster's genesis hash and what the authority must hold first: the
 *          vouchers, a voucher's rent and a network fee each, and its own minimum (the week's Crumbs fund).
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import type { Plan } from "./plan";
import { memoOf } from "./programs";

export const voucherFileName = (plan: Plan) => `${plan.program.name}-batch-${plan.batch}.json`;

export function voucherFile(plan: Plan): string {
  return `${JSON.stringify(
    {
      program: plan.program.name,
      batch: plan.batch,
      voucher_authority: plan.payer,
      genesis: plan.genesis,
      statement: plan.statement,
      as_of_slot: plan.asOfSlot,
      needed_lamports: plan.needed.toString(),
      funding_memo: plan.funding.memo,
      lines: plan.send.map((l) => ({
        ...{ idx: l.idx, baker: l.wallet, lamports: l.amount.toString(), nonce: String(l.nonce) },
        ...{ voucher: l.voucher, memo: memoOf(plan.program, plan.batch, l.idx) },
      })),
    },
    null,
    2,
  )}\n`;
}

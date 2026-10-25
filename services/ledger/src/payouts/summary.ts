/**
 * Purpose: what a person reads before funding and signing a batch, and the dry run's output (Sprint 31), as the
 *          referral's summary: the program and its memo, the statement and slot it pays from, the cluster (its genesis
 *          hash), the rent minimum as the RPC answered it, each line to send with what it is made of, each carried line,
 *          each line held for a person with why (never in the signing file), whether each transfer was simulated, how
 *          far back the payer's history was read; and the weekly funding (Ronaldo, 2026-10-25): the lines' total, the
 *          reserve for network fees (and a voucher's rent, for the voucher batches), what the payer holds, and what the
 *          multisig is asked to send it, with the memo that transfer must carry. Nothing here adds up another program's
 *          amounts or holds a line back for a cap (§9.4).
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import type { ScanReport } from "./landed";
import type { Held, Line, Plan } from "./plan";
import { solOf } from "./programs";
import { afterAStop } from "./script";

const made = (l: Line) =>
  Object.entries(l.components).length === 0
    ? ""
    : `; ${Object.entries(l.components)
        .map(([k, v]) => `${k} ${solOf(BigInt(v))}`)
        .join(", ")}`;
const sendLine = (l: Line) =>
  `  ${l.idx}  ${l.wallet}  ${solOf(l.amount)} SOL  (earned ${solOf(l.earned)}, paid before ${solOf(l.paidBefore)}` +
  `${l.nonce === null ? "" : `, voucher nonce ${l.nonce}`}${made(l)})`;
const carriedLine = (l: Line) => `  ${l.wallet}  ${solOf(l.amount)} SOL  (balance ${l.balance}, minimum ${l.rentMin})`;
const heldLine = (l: Held) => `  ${l.wallet}  ${solOf(l.amount)} SOL  (${l.reason})`;

function historyLine(scan: ScanReport | undefined): string {
  if (!scan) return "The payer's history was not read for this summary.";
  const read = scan.since === null ? "from the oldest the RPC returned" : "since the last scan";
  const first = scan.first === null ? "none yet" : `${scan.first.signature} (slot ${scan.first.slot})`;
  return `Payer history: ${scan.scanned} new transaction(s) read ${read}; the oldest this ledger ever read is ${first}.`;
}

export function batchSummary(plan: Plan, dryRun: boolean, scan?: ScanReport): string {
  const p = plan.program;
  const f = plan.funding;
  const checked =
    p.kind === "voucher" ? "signed in the team panel" : plan.checked ? "each one simulated" : "not simulated";
  return [
    `Brot Markets: ${p.name} payouts (${p.pays}), batch ${plan.batch}${dryRun ? " (dry run: nothing written)" : ""}`,
    `Memo of each line: ${p.memoPrefix}:${plan.batch}:<line>. From the statement ${plan.statement}, as of slot ` +
      `${plan.asOfSlot}, on the cluster ${plan.genesis} (genesis).`,
    historyLine(scan),
    `Rent-exempt minimum of an empty wallet, as the RPC answered it: ${plan.rentMin} lamports.`,
    "",
    `Weekly funding of the ${p.payer} ${plan.payer}, from the multisig:`,
    `  the batch's total ${solOf(f.total)} SOL, plus a reserve of ${solOf(f.reserve)} SOL (network fees` +
      `${p.kind === "voucher" ? ", each voucher's rent" : ""} and the wallet's own minimum);`,
    `  the wallet holds ${solOf(f.balance)} SOL, so the multisig sends ${solOf(f.requested)} SOL` +
      `${f.requested > 0n ? `, with the memo ${f.memo}` : ": nothing to send"}.`,
    "",
    `To send: ${plan.send.length} line(s), ${solOf(plan.total)} SOL, ${checked}.`,
    ...plan.send.map(sendLine),
    `Carried to the next batch, pending (it would leave the wallet below the rent-exempt minimum): ${plan.carried.length}.`,
    ...plan.carried.map(carriedLine),
    `Held for a person (never in the signing file): ${plan.held.length}.`,
    ...plan.held.map(heldLine),
    "",
    p.kind === "voucher"
      ? "Sign the batch's file in the team panel with the voucher authority's wallet, then record."
      : `Run the signing file once. After any stop or failure, ${afterAStop(plan)}.`,
    "",
  ].join("\n");
}

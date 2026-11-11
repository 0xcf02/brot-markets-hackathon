/**
 * Purpose: what a person reads before funding and signing a batch, and the dry run's output (Sprint 31), as the
 *          referral's summary: the program and its memo, the statement and slot it pays from, the cluster (its genesis
 *          hash), the rent minimum as the RPC answered it, each line to send with what it is made of, each carried line,
 *          each line held for a person with why (never in the signing file), whether each transfer was simulated, how
 *          far back the payer's history was read; and the weekly funding (Ronaldo, 2026-10-25): the lines' total, the
 *          reserve for network fees (and a voucher's rent, for the voucher batches), what the payer holds, and what the
 *          multisig is asked to send it, with the memo that transfer must carry. Nothing here adds up another program's
 *          amounts or holds a line back for a cap (§9.4). Since the fix round: the digest of the lines the dry run shows
 *          for `prepare --approved`, and the plan file's name, SHA-256 and NOT_AFTER time, which the signer is given;
 *          and the BD's fixed pays in USDC (decision D), each line in its asset and the USDC the multisig sends.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import { formatUtc } from "@brot/sdk/read";

import type { ScanReport } from "./landed";
import type { Held, Line, Plan } from "./plan";
import { solOf } from "./programs";
import { usdcOf } from "./usdc";

/** What to do after any stop or failure: never run the signer again on that plan. */
export const afterAStop = (plan: Pick<Plan, "program" | "batch">) =>
  `do not sign it again: wait 2 minutes (a blockhash expires and the chain finalizes), then on the server run ` +
  `record --program ${plan.program.name}, then record --cancel ${plan.batch} (what did not land is owed again), then ` +
  `prepare a new batch`;

/** How the person signs, and what to check first. */
function signing(plan: Plan, digest: string | null, file: { name: string; sha256: string } | null, dryRun: boolean) {
  if (digest === null) return ["Nothing to send."];
  if (dryRun)
    return [`Lines' digest, to approve: ${digest}`, `Once funded: prepare ... --approved ${digest} --out <dir>`];
  if (file === null) return [`Lines' digest: ${digest}`];
  const until = formatUtc(BigInt(plan.notAfter));
  if (plan.program.kind === "voucher")
    return [`Plan ${file.name}, SHA-256 ${file.sha256}, valid until ${until}: sign it in the team panel, then record.`];
  return [
    `Plan ${file.name}, SHA-256 ${file.sha256}, valid until ${until}. Where the operations wallet signs, ONCE:`,
    `  SIGNER=usb://ledger PAYOUTS_RPC_URL_FILE=<file> bun scripts/payouts/sign.ts --plan ${file.name} --sha256 ${file.sha256} \\`,
    "    --approved <the lines' digest, copied from the multisig's approval record, not from this summary>",
    `After any stop or failure, ${afterAStop(plan)}.`,
  ];
}

const made = (l: Line) =>
  Object.entries(l.components).length === 0
    ? ""
    : `; ${Object.entries(l.components)
        .map(([k, v]) => `${k} ${solOf(BigInt(v))}`)
        .join(", ")}`;
/** An amount in its asset: SOL, or USDC for the BD's fixed pay (decision D). */
const amountOf = (l: Line, v: bigint = l.amount) => (l.asset === "usdc" ? `${usdcOf(v)} USDC` : `${solOf(v)} SOL`);
const usdcTail = (l: Line) =>
  l.asset !== "usdc" ? "" : `, to ${l.tokenAccount}${l.createAta ? ", created in the same transaction" : ""}`;
const sendLine = (l: Line) =>
  `  ${l.idx}  ${l.wallet}  ${amountOf(l)}  (earned ${amountOf(l, l.earned)}, paid before ${amountOf(l, l.paidBefore)}` +
  `${l.nonce === null ? "" : `, voucher nonce ${l.nonce}`}${usdcTail(l)}${made(l)})`;
const carriedLine = (l: Line) => `  ${l.wallet}  ${amountOf(l)}  (balance ${l.balance}, minimum ${l.rentMin})`;
const heldLine = (l: Held) => `  ${l.wallet}  ${amountOf(l)}  (${l.reason})`;

/** The USDC the multisig sends for the batch's USDC lines (the BD's fixed pay, the sponsor's BD on a USDC prize), under
 * the same memo; nothing when the batch has none. */
function usdcFunding(plan: Plan): string[] {
  const u = plan.funding.usdc;
  if (u === null) return [];
  return [
    `  and the USDC lines' ${usdcOf(u.total)} USDC (mint ${u.mint}) into the wallet's own USDC account ${u.source}:`,
    `  it holds ${usdcOf(u.balance)} USDC, so the multisig sends ${usdcOf(u.requested)} USDC` +
      `${u.requested > 0n ? `, with the memo ${plan.funding.memo}` : ": nothing to send"}.`,
  ];
}

function historyLine(scan: ScanReport | undefined): string {
  if (!scan) return "The payer's history was not read for this summary.";
  const read = scan.since === null ? "from the oldest the RPC returned" : "since the last scan";
  const first = scan.first === null ? "none yet" : `${scan.first.signature} (slot ${scan.first.slot})`;
  return `Payer history: ${scan.scanned} new transaction(s) read ${read}; the oldest this ledger ever read is ${first}.`;
}

export function batchSummary(
  plan: Plan,
  dryRun: boolean,
  scan?: ScanReport,
  digest: string | null = null,
  file: { name: string; sha256: string } | null = null,
): string {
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
      `${p.kind === "voucher" ? ", each voucher's rent" : ""}${f.usdc ? ", each new USDC account's rent" : ""} and ` +
      "the wallet's own minimum);",
    `  the wallet holds ${solOf(f.balance)} SOL, so the multisig sends ${solOf(f.requested)} SOL` +
      `${f.requested > 0n ? `, with the memo ${f.memo}` : ": nothing to send"}${f.usdc ? ";" : "."}`,
    ...usdcFunding(plan),
    "",
    `To send: ${plan.send.length} line(s), ${solOf(plan.total)} SOL` +
      `${f.usdc ? ` and ${usdcOf(f.usdc.total)} USDC` : ""}, ${checked}${f.usdc ? " (each SOL line)" : ""}.`,
    ...plan.send.map(sendLine),
    `Carried to the next batch, pending (it would leave the wallet below the rent-exempt minimum): ${plan.carried.length}.`,
    ...plan.carried.map(carriedLine),
    `Held for a person (never in the signing file): ${plan.held.length}.`,
    ...plan.held.map(heldLine),
    "",
    ...signing(plan, digest, file, dryRun),
    "",
  ].join("\n");
}

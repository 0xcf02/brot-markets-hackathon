/**
 * Purpose: what the chain says landed for one program (Sprint 31), generalized from the referral's landing scan
 *          (services/indexer/src/referral/landed.ts): the payer's own signatures at `finalized`, back to the last one
 *          scanned, each successful transaction read (JSON, every version the cluster serves: a transaction this client
 *          cannot read stops the scan, named, since skipping it could pay twice). Under this program's memo
 *          (`<prefix>:<batch>:<index>`, never another program's): for a transfer program, each System Program transfer
 *          from the payer and, for the BD's fixed pay (decision D), each USDC token move from the payer's account of the
 *          cluster's mint, to the owner of the receiving account; for the voucher batches, each `VoucherLoaded` the
 *          voucher authority loaded (decoded by the SDK). Under `brot-funding:<program>:<batch>`: each SOL transfer, and
 *          each USDC move of the mint, into the payer, top-level or inside a multisig's instruction, recorded as that
 *          batch's funding in its asset, and counted only when it came from the configured multisig vault (the fix
 *          round); the payer's USDC account's own history too, since a USDC funding never names the payer. Each is
 *          recorded once, by signature and instruction; one matching its prepared row turns it `landed`, anything else
 *          is landed with a note, so no ledger pays twice. Every memo under the prefix counts, a malformed one too.
 * Version: 0.1.0 (the fix round: the multisig's fundings only; USDC; the memo helpers the replay guard reads)
 * Sprint:  31 (the payout pipeline)
 */
import {
  accountKeysOf,
  MAX_TRANSACTION_VERSION,
  decodeTransactionEvents,
  type RpcTransaction,
  type SolanaRpc,
} from "@brot/sdk/read";

import { listNewer } from "../../../indexer/src/listing";
import { isFailed, isUnreadable, readTransaction } from "../../../indexer/src/read-tx";
import type { Store } from "../store";
import { parseFundingMemo, parseMemo, type PayoutProgram } from "./programs";
import { recordFunding, recordLanding, type Landing } from "./record-landing";
import { instructionsOf, memosOf, tokenMovesOf, transfersOf } from "./tx-parts";
import { ataOf } from "./usdc";

export { memosOf } from "./tx-parts";

export type Recorded = { landing: Landing; note: string | null };
export type ScanReport = {
  scanned: number;
  recorded: Recorded[];
  fundings: {
    batch: number;
    lamports: bigint;
    asset: Landing["asset"];
    signature: string;
    sender: string;
    accepted: boolean;
  }[];
  stoppedAt: string | null;
  since: string | null;
  first: { signature: string; slot: number } | null;
};

/** Whether `memo` is under the program's prefix (a malformed one too). */
export const underPrefix = (program: PayoutProgram, memo: string) =>
  memo === program.memoPrefix || memo.startsWith(`${program.memoPrefix}:`);

/** The payouts and fundings of `program` in one successful transaction of `payer`; USDC only of `usdcMint`. */
export function landingsOf(tx: RpcTransaction, payer: string, program: PayoutProgram, usdcMint: string | null = null) {
  if (!tx.meta || tx.meta.err !== null) return { payouts: [] as Landing[], fundings: [] as Landing[] };
  const signature = tx.transaction.signatures[0]!;
  const keys = accountKeysOf(tx);
  const ixs = instructionsOf(tx);
  const memos = memosOf(tx);
  const lines = memos.map((m) => parseMemo(program, m)).filter((m) => m !== null);
  const funded = memos.map((m) => parseFundingMemo(program, m)).filter((b) => b !== null);
  const moves = usdcMint === null ? [] : tokenMovesOf(tx, ixs, keys).filter((m) => m.mint === usdcMint);
  // A token account the transaction pays into is never a SOL payee: its creation's rent is not a payout.
  const tokenAccounts = new Set(moves.map((m) => m.destination));
  const transfers = transfersOf(ixs, keys).filter((t) => !tokenAccounts.has(t.to));
  const slot = Number(tx.slot);
  const at = (o: { at: number; wallet: string; lamports: bigint; asset: Landing["asset"]; nonce: bigint | null }) =>
    ({ signature, ix: o.at, slot, wallet: o.wallet, lamports: o.lamports, asset: o.asset, nonce: o.nonce }) as const;
  const fundings: Landing[] =
    funded.length !== 1
      ? []
      : [
          ...transfers
            .filter((t) => t.to === payer && t.from !== payer)
            .map((t) => ({ wallet: t.from, lamports: t.lamports, asset: "sol" as const, at: t.at })),
          ...moves
            .filter((m) => m.to === payer && m.from !== payer)
            .map((m) => ({ wallet: m.from ?? m.authority, lamports: m.units, asset: "usdc" as const, at: m.at })),
        ].map((f) => ({ ...at({ ...f, nonce: null }), batch: funded[0]!, idx: 0, irregular: null }));
  // Every memo under the program's prefix counts, a malformed one too (as the referral's scan): what left the payer
  // under it is recorded as paid, with a note, so a hand-typed memo can never make the pipeline pay twice.
  const prefixed = memos.filter((m) => underPrefix(program, m));
  if (prefixed.length === 0) return { payouts: [], fundings };
  const sent =
    program.kind === "transfer"
      ? [
          ...transfers
            .filter((t) => t.from === payer)
            .map((t) => ({ at: t.at, wallet: t.to, lamports: t.lamports, asset: "sol" as const, nonce: null })),
          ...moves
            .filter((m) => m.from === payer || m.authority === payer)
            .map((m) => ({
              at: m.at,
              wallet: m.to ?? m.destination,
              lamports: m.units,
              asset: "usdc" as const,
              nonce: null,
            })),
        ]
      : decodeTransactionEvents(tx)
          .filter((e) => e.name === "VoucherLoaded" && e.data.loadedBy === payer)
          .map((e) => {
            const d = (e as Extract<typeof e, { name: "VoucherLoaded" }>).data;
            const place = (Number(e.key.ixIndex) + 1) * 1_000 + Number(e.key.innerIndex);
            return {
              at: place,
              wallet: d.baker as string,
              lamports: d.lamports,
              asset: "sol" as const,
              nonce: d.nonce as bigint | null,
            };
          });
  const regular = prefixed.length === 1 && lines.length === 1 && sent.length === 1;
  const irregular = regular ? null : `irregular: ${prefixed.length} line memo(s), ${sent.length} payout(s)`;
  const named = lines[0] ?? { batch: 0, idx: 0 };
  return { payouts: sent.map((s): Landing => ({ ...at(s), ...named, irregular })), fundings };
}

/**
 * Scans `payer`'s signatures newer than the last scanned, oldest first, recording each landing with the scan's place;
 * then, for the BD's fixed pay, its USDC account's own, since a USDC funding into that account never names the payer.
 */
export async function scanLandings(
  rpc: SolanaRpc,
  ledger: Store,
  program: PayoutProgram,
  payer: string,
  options: { timeoutMs?: number; pageSize?: number; multisig: string; usdcMint?: string | null },
): Promise<ScanReport> {
  const usdcMint = options.usdcMint ?? null;
  const report = await scanOne(rpc, ledger, program, payer, payer, options);
  if (usdcMint === null || report.stoppedAt !== null) return report;
  const tokens = await scanOne(rpc, ledger, program, payer, await ataOf(payer, usdcMint), options);
  return {
    ...report,
    ...{ scanned: report.scanned + tokens.scanned, stoppedAt: tokens.stoppedAt },
    ...{ recorded: [...report.recorded, ...tokens.recorded], fundings: [...report.fundings, ...tokens.fundings] },
  };
}

/** One address's new signatures (the payer's or its USDC account's), each recorded once by signature and instruction. */
async function scanOne(
  rpc: SolanaRpc,
  ledger: Store,
  program: PayoutProgram,
  payer: string,
  scanned: string,
  options: { timeoutMs?: number; pageSize?: number; multisig: string; usdcMint?: string | null },
): Promise<ScanReport> {
  const o = { timeoutMs: options.timeoutMs ?? 20_000, pageSize: options.pageSize ?? 1_000 };
  const place = () =>
    ledger.db.query("SELECT * FROM scans WHERE payer = ?").get(scanned) as {
      last_signature: string;
      first_signature: string;
      first_slot: number;
    } | null;
  const since = place()?.last_signature ?? null;
  const listed = (await listNewer(rpc, scanned, since, o)).reverse();
  const report: ScanReport = { scanned: 0, recorded: [], fundings: [], stoppedAt: null, since, first: null };
  const done = () => {
    const at = place();
    return { ...report, first: at === null ? null : { signature: at.first_signature, slot: at.first_slot } };
  };
  for (const s of listed) {
    const read = s.failed ? null : await readTransaction(rpc, s.signature, o.timeoutMs);
    if (read !== null && isUnreadable(read))
      throw new Error(
        `the payout scan cannot read ${s.signature} (-32015: newer than version ${MAX_TRANSACTION_VERSION}): it stops there`,
      );
    if (read !== null && isFailed(read))
      throw new Error(`the payout scan could not read ${s.signature} (${read.failed})`);
    const tx = read as RpcTransaction | null;
    if (!s.failed && tx === null) return { ...done(), stoppedAt: s.signature };
    ledger.tx(() => {
      const found =
        tx === null ? { payouts: [], fundings: [] } : landingsOf(tx, payer, program, options.usdcMint ?? null);
      for (const landing of found.payouts) {
        const note = recordLanding(ledger, landing);
        if (note !== undefined) report.recorded.push({ landing, note });
      }
      for (const f of found.fundings)
        if (recordFunding(ledger, f, options.multisig))
          report.fundings.push({
            ...{ batch: f.batch, lamports: f.lamports, asset: f.asset, signature: f.signature, sender: f.wallet },
            accepted: f.wallet === options.multisig,
          });
      ledger.db.run(
        `INSERT INTO scans (payer, last_signature, last_slot, first_signature, first_slot) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (payer) DO UPDATE SET last_signature = excluded.last_signature, last_slot = excluded.last_slot`,
        [scanned, s.signature, s.slot, s.signature, s.slot],
      );
    });
    report.scanned += 1;
  }
  return done();
}

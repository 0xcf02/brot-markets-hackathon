/**
 * Purpose: what the chain says landed for one program (Sprint 31), generalized from the referral's landing scan
 *          (services/indexer/src/referral/landed.ts): the payer's own signatures at `finalized`, back to the last one
 *          scanned, each successful transaction read (JSON, every version the cluster serves: a transaction this client
 *          cannot read stops the scan, named, since skipping it could pay twice). Under this program's memo
 *          (`<prefix>:<batch>:<index>`, never another program's): for a transfer program, each System Program transfer
 *          from the payer; for the voucher batches, each `VoucherLoaded` the voucher authority loaded (decoded by the
 *          SDK). Under `brot-funding:<program>:<batch>`: each transfer into the payer, top-level or inside a multisig's
 *          instruction, recorded as that batch's funding. Each is recorded once, by its signature and instruction; one
 *          that matches its prepared row turns it `landed`, anything else is recorded as landed with a note, so a lost,
 *          stale or bypassed ledger never pays twice.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import { getBase58Encoder } from "@solana/kit";
import {
  accountKeysOf,
  decodeTransactionEvents,
  MAX_TRANSACTION_VERSION,
  type RpcTransaction,
  type SolanaRpc,
} from "@brot/sdk/read";

import { listNewer } from "../../../indexer/src/listing";
import { isFailed, isUnreadable, readTransaction } from "../../../indexer/src/read-tx";
import type { Store } from "../store";
import { parseFundingMemo, parseMemo, type PayoutProgram } from "./programs";
import { recordFunding, recordLanding, type Landing } from "./record-landing";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const MEMO_PROGRAMS = new Set([
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
]);

export type Recorded = { landing: Landing; note: string | null };
export type ScanReport = {
  scanned: number;
  recorded: Recorded[];
  fundings: { batch: number; lamports: bigint; signature: string }[];
  stoppedAt: string | null;
  since: string | null;
  first: { signature: string; slot: number } | null;
};

type Ix = { programIdIndex: number; accounts: readonly number[]; data: string; at: number };
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const bytesOf = (ix: Ix) => new Uint8Array(getBase58Encoder().encode(ix.data));

/** Every instruction, top-level then inner, each with a place unique in its transaction. */
function instructionsOf(tx: RpcTransaction): Ix[] {
  const top = (tx.transaction.message as unknown as { instructions?: readonly Omit<Ix, "at">[] }).instructions ?? [];
  const inner = (tx.meta?.innerInstructions ?? []).flatMap((g) =>
    (g.instructions as unknown as Omit<Ix, "at">[]).map((ix, j) => ({ ...ix, at: (Number(g.index) + 1) * 1_000 + j })),
  );
  return [...top.map((ix, i) => ({ ...ix, at: i })), ...inner];
}

/** The System Program transfers among `ixs`, as (from, to, lamports). */
function transfersOf(ixs: readonly Ix[], keys: readonly string[]) {
  return ixs
    .filter((ix) => keys[ix.programIdIndex] === SYSTEM_PROGRAM)
    .map((ix) => ({ ix, data: bytesOf(ix) }))
    .filter((t) => t.data.length === 12 && view(t.data).getUint32(0, true) === 2)
    .map((t) => ({
      at: t.ix.at,
      from: keys[t.ix.accounts[0]],
      to: keys[t.ix.accounts[1]],
      lamports: view(t.data).getBigUint64(4, true),
    }));
}

/** The payouts and fundings of `program` in one successful transaction of `payer`. */
export function landingsOf(tx: RpcTransaction, payer: string, program: PayoutProgram) {
  if (!tx.meta || tx.meta.err !== null) return { payouts: [] as Landing[], fundings: [] as Landing[] };
  const signature = tx.transaction.signatures[0];
  const keys = accountKeysOf(tx);
  const ixs = instructionsOf(tx);
  const memos = ixs
    .filter((ix) => MEMO_PROGRAMS.has(keys[ix.programIdIndex]))
    .map((ix) => new TextDecoder().decode(bytesOf(ix)));
  const lines = memos.map((m) => parseMemo(program, m)).filter((m) => m !== null);
  const funded = memos.map((m) => parseFundingMemo(program, m)).filter((b) => b !== null);
  const transfers = transfersOf(ixs, keys);
  const slot = Number(tx.slot);
  const fundings =
    funded.length !== 1
      ? []
      : transfers
          .filter((t) => t.to === payer && t.from !== payer)
          .map((t): Landing => ({
            signature,
            ix: t.at,
            slot,
            batch: funded[0]!,
            idx: 0,
            wallet: t.from,
            lamports: t.lamports,
            nonce: null,
            irregular: null,
          }));
  // Every memo under the program's prefix counts, a malformed one too (as the referral's scan): what left the payer
  // under it is recorded as paid, with a note, so a hand-typed memo can never make the pipeline pay twice.
  const prefixed = memos.filter((m) => m === program.memoPrefix || m.startsWith(`${program.memoPrefix}:`));
  if (prefixed.length === 0) return { payouts: [], fundings };
  const sent =
    program.kind === "transfer"
      ? transfers
          .filter((t) => t.from === payer)
          .map((t) => ({ at: t.at, wallet: t.to, lamports: t.lamports, nonce: null }))
      : decodeTransactionEvents(tx)
          .filter((e) => e.name === "VoucherLoaded" && e.data.loadedBy === payer)
          .map((e) => {
            const d = (e as Extract<typeof e, { name: "VoucherLoaded" }>).data;
            const at = (Number(e.key.ixIndex) + 1) * 1_000 + Number(e.key.innerIndex);
            return { at, wallet: d.baker as string, lamports: d.lamports, nonce: d.nonce as bigint | null };
          });
  const regular = prefixed.length === 1 && lines.length === 1 && sent.length === 1;
  const irregular = regular ? null : `irregular: ${prefixed.length} line memo(s), ${sent.length} payout(s)`;
  const named = lines[0] ?? { batch: 0, idx: 0 };
  const payouts = sent.map((s): Landing => ({
    signature,
    ix: s.at,
    slot,
    ...named,
    wallet: s.wallet,
    lamports: s.lamports,
    nonce: s.nonce,
    irregular,
  }));
  return { payouts, fundings };
}

/** Scans `payer`'s signatures newer than the last scanned, oldest first, recording each landing with the scan's place. */
export async function scanLandings(
  rpc: SolanaRpc,
  ledger: Store,
  program: PayoutProgram,
  payer: string,
  options: { timeoutMs?: number; pageSize?: number } = {},
): Promise<ScanReport> {
  const o = { timeoutMs: options.timeoutMs ?? 20_000, pageSize: options.pageSize ?? 1_000 };
  const place = () =>
    ledger.db.query("SELECT * FROM scans WHERE payer = ?").get(payer) as {
      last_signature: string;
      first_signature: string;
      first_slot: number;
    } | null;
  const since = place()?.last_signature ?? null;
  const listed = (await listNewer(rpc, payer, since, o)).reverse();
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
      const found = tx === null ? { payouts: [], fundings: [] } : landingsOf(tx, payer, program);
      for (const landing of found.payouts) {
        const note = recordLanding(ledger, landing);
        if (note !== undefined) report.recorded.push({ landing, note });
      }
      for (const f of found.fundings)
        if (recordFunding(ledger, f))
          report.fundings.push({ batch: f.batch, lamports: f.lamports, signature: f.signature });
      ledger.db.run(
        `INSERT INTO scans (payer, last_signature, last_slot, first_signature, first_slot) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (payer) DO UPDATE SET last_signature = excluded.last_signature, last_slot = excluded.last_slot`,
        [payer, s.signature, s.slot, s.signature, s.slot],
      );
    });
    report.scanned += 1;
  }
  return done();
}

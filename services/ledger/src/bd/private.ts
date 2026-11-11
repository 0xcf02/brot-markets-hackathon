/**
 * Purpose: the personal fields of the BD and sponsor registries, kept outside the signed, chained text (Sprint 32;
 *          `.claude/rules/privacy-audit.md`; TP §8.6's first condition: "personal fields kept outside the signed,
 *          chained text before the first real write"), so a deletion request never breaks a chain: one row per BD or
 *          sponsor id in a plain table of the same file (`private_fields`), with its display name, a contact, an opaque
 *          contract reference and, for a sponsor, its logo's address; who last set it is an operator id (`role:<name>`
 *          or `key:<fingerprint>`, never a person's name, as the price ledger's manual prices). Each field is bounded
 *          and plain text (no control character); a logo is an `https://` address. Erasing a subject's fields appends a
 *          team-signed `private.erased` record (who and when, nothing erased in it) and deletes the row in the same
 *          transaction, then moves the WAL into the file and truncates it, refusing to report success while a reader
 *          keeps the old page; the file runs with `secure_delete` (store.ts), so the bytes are overwritten, and the
 *          nightly copies (`VACUUM INTO`, which copies no deleted row) forget it as they age out. An export is a BD's
 *          fields, the records that name it in either registry (the BDs it referred included), and its wallets' payout
 *          rows; or one wallet's records and payouts (a creator's, a sponsor's). Only the team panel's
 *          token-held route reads the names (panel/overview.ts); no public route serves any of it.
 *          Since Sprint 33 the KOL whitelist's names too (`kol-<n>`, panel/kols.ts), set from the panel by a signed request.
 *          Since the fix round the exports carry the KOL records too, and each `private.set` nonce is kept.
 * Version: 0.3.1 (the fix round: KOL exports, used requests; 0.3.0, KOL subjects)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 33
 */
import { readRecords, recordOfText, type RecordRow } from "../record-rows";
import { RecordRefused, type SignedRecord } from "../records";
import { checkpoint, type Store } from "../store";

export const PRIVATE_SCHEMA: readonly string[] = [
  `CREATE TABLE private_fields (
    subject TEXT PRIMARY KEY, display_name TEXT NOT NULL, contact TEXT, contract_ref TEXT, logo_ref TEXT,
    updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)`,
  // Each signed `private.set` request's nonce, kept with the change it made (Sprint 33's fix round), so a restart never
  // lets the same signed text set a subject's fields again within its window; pruned once the window has passed.
  `CREATE TABLE used_requests (nonce TEXT PRIMARY KEY, until INTEGER NOT NULL)`,
];

export type PrivateFields = { displayName: string; contact?: string; contractRef?: string; logoRef?: string };
export type PrivateRow = PrivateFields & { subject: string; updatedAt: number; updatedBy: string };

/** Fields refused before anything is written. */
export class PrivateRefused extends Error {
  override name = "PrivateRefused";
}

const SUBJECT = /^(bd|sponsor|kol)-[1-9][0-9]{0,5}$/;
const OPERATOR = /^(role:(cto|ops|admin|team)|key:[1-9A-HJ-NP-Za-km-z]{4,12})$/;
const plain = (text: string | undefined, max: number, name: string) => {
  if (text === undefined) return null;
  if (text.length === 0 || text.length > max || /[\u0000-\u001f\u007f]/.test(text))
    throw new PrivateRefused(`${name}: 1 to ${max} characters of plain text`);
  return text;
};

/** Sets (replaces) a subject's private fields. */
export function setPrivate(store: Store, subject: string, f: PrivateFields, o: { by: string; now: number }): void {
  if (!SUBJECT.test(subject)) throw new PrivateRefused("the subject is not a BD, sponsor or KOL id");
  if (!OPERATOR.test(o.by)) throw new PrivateRefused("--by is an operator id (role:cto|ops|admin|team or key:<id>)");
  const logo = plain(f.logoRef, 300, "the logo");
  if (logo !== null && !/^https:\/\/[^\s'"`<>]+$/.test(logo)) throw new PrivateRefused("the logo: an https:// address");
  store.db.run(
    `INSERT OR REPLACE INTO private_fields
       (subject, display_name, contact, contract_ref, logo_ref, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      ...[subject, plain(f.displayName, 80, "the name")!, plain(f.contact, 200, "the contact")],
      ...[plain(f.contractRef, 64, "the contract reference"), logo, o.now, o.by],
    ],
  );
}

type Row = {
  subject: string;
  display_name: string;
  contact: string | null;
  contract_ref: string | null;
  logo_ref: string | null;
  updated_at: number;
  updated_by: string;
};

/** A subject's private fields, or null. */
export function privateOf(store: Store, subject: string): PrivateRow | null {
  const r = store.db.query("SELECT * FROM private_fields WHERE subject = ?").get(subject) as Row | null;
  if (r === null) return null;
  return {
    ...{ subject: r.subject, displayName: r.display_name, updatedAt: r.updated_at, updatedBy: r.updated_by },
    ...(r.contact === null ? {} : { contact: r.contact }),
    ...(r.contract_ref === null ? {} : { contractRef: r.contract_ref }),
    ...(r.logo_ref === null ? {} : { logoRef: r.logo_ref }),
  };
}

/** An erasure recorded and its row deleted, whose old page a reader still keeps in the file: checkpoint again. */
export class ErasureNotFlushed extends Error {
  override name = "ErasureNotFlushed";
  constructor(readonly seq: number) {
    super(`erased and recorded (record ${seq}), but a reader holds an older snapshot: run the checkpoint again`);
  }
}

/**
 * Erases a subject's private fields: `append` writes the signed `private.erased` record through the registry's own
 * append (which checks it) and runs the delete it is handed in the same transaction; a row still there after it (a
 * caller that dropped `alongside`) is deleted then. The WAL is then moved into the file and truncated, retried three
 * times; while a reader of an older snapshot stops it, `ErasureNotFlushed` says so (the second review).
 */
export async function erasePrivate(
  store: Store,
  subject: string,
  r: SignedRecord,
  append: (alongside: () => void) => Promise<number>,
): Promise<number> {
  const record = recordOfText(r.message);
  if (record?.kind !== "private.erased" || record.subject !== subject)
    throw new RecordRefused("the erasure is a private.erased record of this subject");
  const erase = () => void store.db.run("DELETE FROM private_fields WHERE subject = ?", [subject]);
  const seq = await append(erase);
  if (privateOf(store, subject) !== null) erase();
  for (let i = 0; i < 3; i += 1) if (checkpoint(store)) return seq;
  throw new ErasureNotFlushed(seq);
}

/** What one registry file holds about a subject: its private fields and every record that names it. */
export const exportSubject = (store: Store, subject: string): { fields: PrivateRow | null; records: RecordRow[] } => ({
  fields: privateOf(store, subject),
  records: readRecords(store).filter((r) => r.subject === subject),
});

const body = (r: RecordRow) =>
  (r.body ?? {}) as { payout_wallet?: string; creator?: string; wallets?: string[]; wallet?: string };
/** The registry files an export reads; the KOL whitelist's since Sprint 33's fix round. */
type Files = { bd: Store; sponsors: Store; levain?: Store; payouts: readonly Store[] };
/** The KOL records naming one of `wallets` (`kol.add`), with every later record of those KOLs. */
const kolRecords = (levain: Store | undefined, wallets: readonly string[]) => {
  if (levain === undefined) return [];
  const rows = readRecords(levain);
  const kols = new Set(rows.filter((r) => wallets.includes(body(r).wallet ?? "")).map((r) => r.subject));
  return rows.filter((r) => kols.has(r.subject));
};
const paysOf = (payouts: readonly Store[], wallets: readonly string[]) =>
  payouts.flatMap((p) =>
    wallets.flatMap((w) => p.db.query("SELECT * FROM payouts WHERE wallet = ? ORDER BY batch, idx").all(w)),
  );

/**
 * Everything the ledger holds about a BD: its fields and records, the BDs it referred (their registrations name it),
 * the sponsors naming it, its wallets' payouts, and the KOL records naming one of its wallets.
 */
export function exportBd(files: Files, id: string) {
  const own = exportSubject(files.bd, id);
  const wallets = [
    ...new Set(own.records.map((r) => body(r).payout_wallet).filter((w): w is string => w !== undefined)),
  ];
  const referred = readRecords(files.bd).filter((r) => (r.body as { referred_by?: string } | null)?.referred_by === id);
  const sponsors = readRecords(files.sponsors).filter((r) => (r.body as { bd?: string } | null)?.bd === id);
  return {
    ...own,
    referred,
    sponsors,
    kols: kolRecords(files.levain, wallets),
    payouts: paysOf(files.payouts, wallets),
  };
}

/**
 * Everything the ledger holds about one wallet (a creator's, a sponsor's or a payee's): the BD records naming it as a
 * payout wallet or a linked creator, the sponsor records listing it, the KOL records naming it, and its payouts.
 */
export function exportWallet(files: Files, wallet: string) {
  const names = (r: RecordRow) => {
    const b = body(r);
    return b.payout_wallet === wallet || b.creator === wallet || (b.wallets ?? []).includes(wallet);
  };
  return {
    ...{ wallet, bd: readRecords(files.bd).filter(names), sponsors: readRecords(files.sponsors).filter(names) },
    kols: kolRecords(files.levain, [wallet]),
    payouts: paysOf(files.payouts, [wallet]),
  };
}

/**
 * Purpose: the personal fields of the BD and sponsor registries, kept outside the signed, chained text (Sprint 32;
 *          `.claude/rules/privacy-audit.md`; TP §8.6's first condition: "personal fields kept outside the signed, chained
 *          text before the first real write"), so a deletion request never breaks a chain: one row per BD or sponsor id
 *          in a plain table of the same file (`private_fields`), with its display name, a contact, an opaque contract
 *          reference and, for a sponsor, its logo's address; who last set it is an operator id (`role:<name>` or
 *          `key:<fingerprint>`, never a person's name, as the price ledger's manual prices). Each field is bounded and
 *          plain text (no control character); a logo is an `https://` address. Erasing a subject's fields appends a
 *          team-signed `private.erased` record first (who and when, nothing erased in it) and then deletes the row;
 *          the live file forgets at once and the nightly copies as they age out (14 day folders, then the server's own
 *          30 days). An export is the subject's row and its records. Nothing here is served by a route.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { readRecords, recordOfText, RecordRefused, type RecordRow, type SignedRecord } from "../records";
import type { Store } from "../store";

export const PRIVATE_SCHEMA: readonly string[] = [
  `CREATE TABLE private_fields (
    subject TEXT PRIMARY KEY, display_name TEXT NOT NULL, contact TEXT, contract_ref TEXT, logo_ref TEXT,
    updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)`,
];

export type PrivateFields = { displayName: string; contact?: string; contractRef?: string; logoRef?: string };
export type PrivateRow = PrivateFields & { subject: string; updatedAt: number; updatedBy: string };

/** Fields refused before anything is written. */
export class PrivateRefused extends Error {
  override name = "PrivateRefused";
}

const SUBJECT = /^(bd|sponsor)-[1-9][0-9]{0,5}$/;
const OPERATOR = /^(role:(cto|ops|admin|team)|key:[1-9A-HJ-NP-Za-km-z]{4,12})$/;
const plain = (text: string | undefined, max: number, name: string) => {
  if (text === undefined) return null;
  if (text.length === 0 || text.length > max || /[\u0000-\u001f\u007f]/.test(text))
    throw new PrivateRefused(`${name}: 1 to ${max} characters of plain text`);
  return text;
};

/** Sets (replaces) a subject's private fields. */
export function setPrivate(store: Store, subject: string, f: PrivateFields, o: { by: string; now: number }): void {
  if (!SUBJECT.test(subject)) throw new PrivateRefused("the subject is not a BD or sponsor id");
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

/**
 * Erases a subject's private fields: `append` writes the signed `private.erased` record (the registry's own append,
 * which checks it), then the row is deleted. The record must name this subject.
 */
export async function erasePrivate(store: Store, subject: string, r: SignedRecord, append: () => Promise<number>) {
  const record = recordOfText(r.message);
  if (record?.kind !== "private.erased" || record.subject !== subject)
    throw new RecordRefused("the erasure is a private.erased record of this subject");
  const seq = await append();
  store.db.run("DELETE FROM private_fields WHERE subject = ?", [subject]);
  return seq;
}

/** What the file holds about a subject: its private fields and every record that names it. */
export const exportSubject = (store: Store, subject: string): { fields: PrivateRow | null; records: RecordRow[] } => ({
  fields: privateOf(store, subject),
  records: readRecords(store).filter((r) => r.subject === subject),
});

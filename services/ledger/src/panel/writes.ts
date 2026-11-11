/**
 * Purpose: the team panel's writes to the ledger's three registries (Sprint 33: "off-chain records (BD links, the
 *          sponsor registry) are written only with a team-signed message, kept with the signer in the ledger"): a
 *          record's draft, the exact text the ledger will accept as the next record of a domain now (its kind and body
 *          checked first, a new subject numbered after the last), which the team member's wallet signs; the signed
 *          record appended through its registry's own checks (bd/registry.ts, bd/sponsors.ts, panel/kols.ts), with
 *          the signer kept in the log; an erasure through bd/private.ts's `erasePrivate`; and a subject's private fields
 *          (a name, a contact, a contract reference, a logo) set by a signed request (panel/request.ts), kept beside the
 *          log with the signer as an operator id (`key:` and the address's first 12 characters, never a name). Every
 *          write needs a signer on LEDGER_RECORD_SIGNERS: an empty list writes nothing. Since the fix round a record's
 *          kind and subject are read by `recordOfText`; a name set after an erasure needs a `private.consent` record
 *          after it; and each `private.set` nonce is kept in the file with the change. Holds no key.
 * Version: 0.2.0 (the fix round)
 * Sprint:  33 (the team panel for v5)
 */
import { z } from "zod";

import { erasePrivate, setPrivate } from "../bd/private";
import { appendBdRecord, BD_BODIES, bdRegistryOf } from "../bd/registry";
import { appendSponsorRecord, SPONSOR_BODIES } from "../bd/sponsors";
import { readRecords, recordOfText } from "../record-rows";
import { nextLink, RecordRefused, recordText, type SignedRecord } from "../records";
import type { Store } from "../store";
import { appendKolRecord, KOL_BODIES } from "./kols";
import { REQUEST_AHEAD, REQUEST_SECONDS, type PanelRequest } from "./request";

export type RegistryDomain = "bd" | "sponsors" | "levain";
export type Registries = { bd: Store; sponsors: Store; levain: Store };

const BODIES: Record<RegistryDomain, Record<string, z.ZodType>> = {
  bd: BD_BODIES,
  sponsors: SPONSOR_BODIES,
  levain: KOL_BODIES,
};
const PREFIX: Record<RegistryDomain, string> = { bd: "bd", sponsors: "sponsor", levain: "kol" };

export const isRegistryDomain = (d: string): d is RegistryDomain => d === "bd" || d === "sponsors" || d === "levain";

/** The next free id of a registry: one above the highest its log names. */
export function nextSubject(store: Store, domain: RegistryDomain): string {
  const prefix = PREFIX[domain];
  const ns = readRecords(store)
    .map((r) => new RegExp(`^${prefix}-([1-9][0-9]*)$`).exec(r.subject)?.[1])
    .filter((n): n is string => n !== undefined)
    .map(Number);
  return `${prefix}-${Math.max(0, ...ns) + 1}`;
}

/** The text the ledger accepts as the domain's next record now; `subject: "new"` takes the next free id. */
export function draftRecord(
  files: Registries,
  domain: RegistryDomain,
  draft: { kind: string; subject: string; body: unknown },
  now: number,
): { message: string; subject: string; seq: number } {
  const store = files[domain];
  const schema = BODIES[domain][draft.kind];
  if (!schema) throw new RecordRefused(`not a ${domain} kind: ${draft.kind.slice(0, 32)}`);
  const body = schema.safeParse(draft.body);
  if (!body.success) throw new RecordRefused(`the ${draft.kind} body: ${body.error.issues[0]?.message}`);
  const subject = draft.subject === "new" ? nextSubject(store, domain) : draft.subject;
  const link = nextLink(store);
  // A record's time must follow its predecessor's: a draft made in the same second as the last record waits one.
  const at = link.lastAt !== null && now <= link.lastAt ? link.lastAt + 1 : now;
  return {
    message: recordText({ domain, kind: draft.kind, subject, body: body.data, at }, link),
    subject,
    seq: link.seq,
  };
}

/** Appends a signed record to its registry, an erasure with its delete; returns its `seq`. */
export async function writeRecord(
  files: Registries,
  domain: RegistryDomain,
  r: SignedRecord,
  o: { signers: readonly string[]; now: number },
): Promise<number> {
  const options = { authorized: (s: string) => o.signers.includes(s), now: o.now };
  const store = files[domain];
  const append = (alongside?: () => void) => {
    const opts = { ...options, alongside };
    if (domain === "bd") return appendBdRecord(store, r, opts);
    if (domain === "sponsors") return appendSponsorRecord(store, bdRegistryOf(files.bd), r, opts);
    return appendKolRecord(store, r, opts);
  };
  // The record as the registry reads it (the fix round: never a pattern over the signed text).
  const record = recordOfText(r.message);
  if (record?.kind === "private.erased" && typeof record.subject === "string") {
    if (!options.authorized(r.signer)) throw new RecordRefused("the signer may not write this record");
    return erasePrivate(store, record.subject, r, append);
  }
  return append();
}

export const PrivatePayload = z
  .object({
    displayName: z.string(),
    contact: z.string().optional(),
    contractRef: z.string().optional(),
    logoRef: z.string().optional(),
  })
  .strict();

/** Sets a registry subject's private fields from a verified `private.set` request by a listed signer. */
export function writePrivate(
  files: Registries,
  domain: RegistryDomain,
  request: PanelRequest,
  o: { signers: readonly string[]; now: number },
): void {
  if (!o.signers.includes(request.wallet)) throw new RecordRefused("the signer may not write this record");
  const fields = PrivatePayload.safeParse(request.payload);
  if (!fields.success) throw new RecordRefused(`the fields: ${fields.error.issues[0]?.message}`);
  const store = files[domain];
  const own = readRecords(store).filter((r) => r.subject === request.subject);
  if (own.length === 0) throw new RecordRefused(`${request.subject} is not in the ${domain} registry`);
  // After an erasure, a name comes back only with a new consent recorded after it (the fix round).
  const last = own.filter((r) => r.kind === "private.erased" || r.kind === "private.consent").at(-1);
  if (last?.kind === "private.erased")
    throw new RecordRefused(`${request.subject}'s fields were erased: record a new consent (private.consent) first`);
  store.tx(() => {
    store.db.run("DELETE FROM used_requests WHERE until <= ?", [o.now]);
    // The nonce kept with the change, in the same transaction: a restart never lets this signed text apply again.
    if (store.db.query("SELECT 1 FROM used_requests WHERE nonce = ?").get(request.nonce))
      throw new RecordRefused("this signed request was already used");
    store.db.run("INSERT INTO used_requests (nonce, until) VALUES (?, ?)", [
      request.nonce,
      request.issuedAt + REQUEST_SECONDS + REQUEST_AHEAD,
    ]);
    setPrivate(store, request.subject, fields.data, { by: `key:${request.wallet.slice(0, 12)}`, now: o.now });
  });
}

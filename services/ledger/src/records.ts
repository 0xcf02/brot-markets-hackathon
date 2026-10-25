/**
 * Purpose: the team-signed record log a domain's file starts with (Sprint 31; Sprint 33's rule: "off-chain records
 *          (BD links, the sponsor registry) are written only with a team-signed message, kept with the signer in the
 *          ledger"): one append-only row per record, the exact message its signer signed (the record's canonical JSON:
 *          domain, kind, subject, body, time, sorted keys, no whitespace), the signer's address and its Ed25519
 *          signature, chained by a SHA-256 hash over the previous row's hash, so a row edited or removed in place
 *          shows. `appendRecord` refuses a message that is not canonical, names another domain, or whose signature
 *          does not verify, and a signer the caller's `authorized` does not accept (who may sign is Sprint 33's: the
 *          team keys, read from the config). `verifyChain` recomputes every hash. Holds no key; signs nothing.
 * Version: 0.0.1
 * Sprint:  31 (the ledger service)
 */
import { createHash } from "node:crypto";
import { getBase58Encoder, getPublicKeyFromAddress, verifySignature, type SignatureBytes } from "@solana/kit";
import { address } from "@solana/kit";

import type { Store } from "./store";

export const RECORDS_SCHEMA: readonly string[] = [
  `CREATE TABLE records (
    seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL, signer TEXT NOT NULL,
    signature TEXT NOT NULL, recorded_at INTEGER NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL UNIQUE)`,
  `CREATE INDEX records_subject ON records (kind, subject, seq)`,
];

export type RecordBody = { domain: string; kind: string; subject: string; body: unknown; at: number };
export type SignedRecord = { message: string; signer: string; signature: string };

/** A record that is not written, with the reason. */
export class RecordRefused extends Error {
  override name = "RecordRefused";
}

/** JSON with every object's keys sorted and no whitespace: one text per value, what a signer signs. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

const ZERO_HASH = "0".repeat(64);
const hashOf = (prev: string, r: SignedRecord) =>
  createHash("sha256").update(`${prev}\n${r.message}\n${r.signer}\n${r.signature}`).digest("hex");

/** Whether `signature` (base58) is `signer`'s Ed25519 signature of `message`'s UTF-8 bytes. */
async function signedBy(r: SignedRecord): Promise<boolean> {
  try {
    const key = await getPublicKeyFromAddress(address(r.signer));
    const bytes = getBase58Encoder().encode(r.signature) as unknown as SignatureBytes;
    return await verifySignature(key, bytes, new TextEncoder().encode(r.message));
  } catch {
    return false;
  }
}

/** Appends `r` to the domain's log after every check; returns its sequence number. */
export async function appendRecord(
  store: Store,
  domain: string,
  r: SignedRecord,
  options: { authorized: (signer: string) => boolean; now: number },
): Promise<number> {
  let parsed: RecordBody;
  try {
    parsed = JSON.parse(r.message) as RecordBody;
  } catch {
    throw new RecordRefused("the message is not JSON");
  }
  if (canonical(parsed) !== r.message) throw new RecordRefused("the message is not in its canonical form");
  if (parsed.domain !== domain) throw new RecordRefused(`the message names the ${parsed.domain} domain, not ${domain}`);
  if (typeof parsed.kind !== "string" || typeof parsed.subject !== "string" || !Number.isInteger(parsed.at))
    throw new RecordRefused("the message lacks its kind, subject or time");
  if (!options.authorized(r.signer)) throw new RecordRefused("the signer may not write this record");
  if (!(await signedBy(r))) throw new RecordRefused("the signature does not verify");
  return store.tx(() => {
    const last = store.db.query("SELECT hash FROM records ORDER BY seq DESC LIMIT 1").get() as { hash: string } | null;
    const prev = last?.hash ?? ZERO_HASH;
    const result = store.db.run(
      `INSERT INTO records (kind, subject, message, signer, signature, recorded_at, prev_hash, hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [parsed.kind, parsed.subject, r.message, r.signer, r.signature, options.now, prev, hashOf(prev, r)],
    );
    return Number(result.lastInsertRowid);
  });
}

/** The first row whose hash or link does not match, or null when the whole chain holds. */
export function verifyChain(store: Store): number | null {
  const rows = store.db.query("SELECT * FROM records ORDER BY seq").all() as (SignedRecord & {
    seq: number;
    prev_hash: string;
    hash: string;
  })[];
  let prev = ZERO_HASH;
  for (const row of rows) {
    if (row.prev_hash !== prev || row.hash !== hashOf(prev, row)) return row.seq;
    prev = row.hash;
  }
  return null;
}

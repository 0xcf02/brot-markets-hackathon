/**
 * Purpose: the team-signed record log a domain's file starts with (Sprint 31; Sprint 33's rule: "off-chain records
 *          (BD links, the sponsor registry) are written only with a team-signed message, kept with the signer in the
 *          ledger"): one append-only row per record, the exact text its signer signed, the signer's address and its
 *          Ed25519 signature, chained by a SHA-256 hash over the previous row's hash. The signed text opens with a line
 *          `brot-ledger-record/2 <domain> <seq> <prev_hash>` (the second fix round: each record signs its place and its
 *          predecessor, so the rows since the last backup cannot be rewritten or re-hashed without a team key), then
 *          the record's canonical JSON (domain, kind, subject, body, time; sorted keys, no whitespace). A signature is
 *          used once; a record's time is within the last 10 minutes, at most a minute ahead, and after its
 *          predecessor's. `verifyChain` re-checks every row's place, link, time, hash and signature, and runs inside
 *          every nightly backup; the chain's head (`chainHead`) is published with each backup and on the system journal
 *          (`checkHead`). `nextLink` is what a signer reads before it signs (Sprint 33's panel). Who may sign is the
 *          caller's `authorized`. Holds no key. Since Sprint 32, `readRecords` gives each row with its record's body,
 *          for the registries that project their state from the log (bd/registry.ts, bd/sponsors.ts).
 * Version: 0.3.0 (Sprint 32: the rows read back with their bodies; 0.2.0, the place and the predecessor signed)
 * Sprint:  31 (the ledger service); 32
 */
import { createHash } from "node:crypto";
import { address, getBase58Encoder, getPublicKeyFromAddress, verifySignature, type SignatureBytes } from "@solana/kit";

import type { Store } from "./store";

export const RECORDS_SCHEMA: readonly string[] = [
  `CREATE TABLE records (
    seq INTEGER PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, at INTEGER NOT NULL, message TEXT NOT NULL,
    signer TEXT NOT NULL, signature TEXT NOT NULL UNIQUE, recorded_at INTEGER NOT NULL, prev_hash TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE)`,
  `CREATE INDEX records_subject ON records (kind, subject, seq)`,
];

export type RecordBody = { domain: string; kind: string; subject: string; body: unknown; at: number };
export type SignedRecord = { message: string; signer: string; signature: string };
export type ChainHead = { seq: number; hash: string };
export type Link = { seq: number; prevHash: string; lastAt: number | null };

/** The signed text's first line names the format, the domain, the record's place and its predecessor's hash. */
export const RECORD_PREFIX = "brot-ledger-record/2";
/** A record's time may be this old at most, and this far ahead (a signer's clock), in seconds. */
export const RECORD_MAX_AGE = 600;
export const RECORD_MAX_AHEAD = 60;
export const ZERO_HASH = "0".repeat(64);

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

/** The exact text a signer signs for `record` at `link`'s place. */
export const recordText = (record: RecordBody, link: Pick<Link, "seq" | "prevHash">) =>
  `${RECORD_PREFIX} ${record.domain} ${link.seq} ${link.prevHash}\n${canonical(record)}`;

const hashOf = (prev: string, r: SignedRecord) =>
  createHash("sha256").update(`${prev}\n${r.message}\n${r.signer}\n${r.signature}`).digest("hex");

/** Where the next record goes: its `seq`, its predecessor's hash and time. */
export function nextLink(store: Store): Link {
  const last = store.db.query("SELECT seq, hash, at FROM records ORDER BY seq DESC LIMIT 1").get() as {
    seq: number;
    hash: string;
    at: number;
  } | null;
  return last === null
    ? { seq: 1, prevHash: ZERO_HASH, lastAt: null }
    : { seq: last.seq + 1, prevHash: last.hash, lastAt: last.at };
}

/** Whether `signature` (base58) is `signer`'s Ed25519 signature of `message`'s UTF-8 bytes. */
export async function signedBy(r: SignedRecord): Promise<boolean> {
  try {
    const key = await getPublicKeyFromAddress(address(r.signer));
    const bytes = getBase58Encoder().encode(r.signature) as unknown as SignatureBytes;
    return await verifySignature(key, bytes, new TextEncoder().encode(r.message));
  } catch {
    return false;
  }
}

/** The record a signed text carries for `domain` at `link`'s place, or the reason it does not. */
function bodyOf(message: string, domain: string, link: Link): RecordBody {
  const newline = message.indexOf("\n");
  const head = newline < 0 ? "" : message.slice(0, newline);
  if (head !== `${RECORD_PREFIX} ${domain} ${link.seq} ${link.prevHash}`) {
    if (!head.startsWith(`${RECORD_PREFIX} ${domain} `))
      throw new RecordRefused(`the message does not open with ${RECORD_PREFIX} ${domain}`);
    throw new RecordRefused(`the message does not sign record ${link.seq} after ${link.prevHash.slice(0, 12)}…`);
  }
  let parsed: RecordBody;
  try {
    parsed = JSON.parse(message.slice(newline + 1)) as RecordBody;
  } catch {
    throw new RecordRefused("the message's record is not JSON");
  }
  if (parsed === null || typeof parsed !== "object") throw new RecordRefused("the message's record is not an object");
  if (parsed.domain !== domain) throw new RecordRefused(`the message names the ${parsed.domain} domain, not ${domain}`);
  if (recordText(parsed, link) !== message) throw new RecordRefused("the message is not in its canonical form");
  if (typeof parsed.kind !== "string" || typeof parsed.subject !== "string" || !Number.isInteger(parsed.at))
    throw new RecordRefused("the message lacks its kind, subject or time");
  if (link.lastAt !== null && parsed.at <= link.lastAt)
    throw new RecordRefused("the record's time is not after its predecessor's");
  return parsed;
}

/** Appends `r` to the domain's log after every check; returns its sequence number. */
export async function appendRecord(
  store: Store,
  domain: string,
  r: SignedRecord,
  options: { authorized: (signer: string) => boolean; now: number },
): Promise<number> {
  const parsed = bodyOf(r.message, domain, nextLink(store));
  if (parsed.at < options.now - RECORD_MAX_AGE || parsed.at > options.now + RECORD_MAX_AHEAD)
    throw new RecordRefused("the record's time is outside its window: sign it again now");
  if (!options.authorized(r.signer)) throw new RecordRefused("the signer may not write this record");
  if (!(await signedBy(r))) throw new RecordRefused("the signature does not verify");
  return store.tx(() => {
    if (store.db.query("SELECT 1 FROM records WHERE signature = ?").get(r.signature))
      throw new RecordRefused("this signature is already recorded");
    const link = nextLink(store);
    bodyOf(r.message, domain, link); // the place again, inside the transaction: another record may have come first
    const result = store.db.run(
      `INSERT INTO records (seq, kind, subject, at, message, signer, signature, recorded_at, prev_hash, hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ...[link.seq, parsed.kind, parsed.subject, parsed.at, r.message, r.signer, r.signature, options.now],
        ...[link.prevHash, hashOf(link.prevHash, r)],
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

/** The first row whose place, link, time, text, hash or signature does not hold, or null when the whole chain holds. */
export async function verifyChain(store: Store, domain: string): Promise<number | null> {
  const rows = store.db.query("SELECT * FROM records ORDER BY seq").all() as (SignedRecord & {
    seq: number;
    at: number;
    prev_hash: string;
    hash: string;
  })[];
  let link: Link = { seq: 1, prevHash: ZERO_HASH, lastAt: null };
  for (const row of rows) {
    if (row.seq !== link.seq || row.prev_hash !== link.prevHash || row.hash !== hashOf(link.prevHash, row))
      return row.seq;
    try {
      if (bodyOf(row.message, domain, link).at !== row.at) return row.seq;
    } catch {
      return row.seq;
    }
    if (!(await signedBy(row))) return row.seq;
    link = { seq: row.seq + 1, prevHash: row.hash, lastAt: row.at };
  }
  return null;
}

/** A recorded row with the record its signed text carries (Sprint 32: the registries read their log through it). */
export type RecordRow = { seq: number; kind: string; subject: string; at: number; body: unknown; signer: string };

/** The record a signed text carries, before its checks (`appendRecord` makes them): its lines after the first. */
export function recordOfText(message: string): RecordBody | null {
  try {
    const parsed = JSON.parse(message.slice(message.indexOf("\n") + 1)) as RecordBody;
    return parsed !== null && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** Every row of the log, in order, with its record's body (rows only `appendRecord` wrote, so each parses). */
export function readRecords(store: Store): RecordRow[] {
  const rows = store.db.query("SELECT seq, kind, subject, at, message, signer FROM records ORDER BY seq").all() as {
    seq: number;
    kind: string;
    subject: string;
    at: number;
    message: string;
    signer: string;
  }[];
  return rows.map((r) => ({ ...r, body: recordOfText(r.message)?.body ?? null }));
}

/** The chain's last row, published with each backup; null for an empty log. */
export const chainHead = (store: Store): ChainHead | null =>
  store.db.query("SELECT seq, hash FROM records ORDER BY seq DESC LIMIT 1").get() as ChainHead | null;

/** Whether the chain still holds a published head: the row at its `seq`, with its hash. */
export const checkHead = (store: Store, head: ChainHead): boolean =>
  (store.db.query("SELECT hash FROM records WHERE seq = ?").get(head.seq) as { hash: string } | null)?.hash ===
  head.hash;

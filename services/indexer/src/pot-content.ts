/**
 * Purpose: a pot's question as its opening signed it (QUESTION-FORMATS-SPEC 1.0.5 sections 4.1, 7.9 and 9; Sprint 50,
 *          lane qs), for what `PotOpened` does not carry: each subject's account, its group, F4's `order_desc`, F5's
 *          bounds, a stake-pool question's epochs, and a house demonstration's operator keys. The ingest keeps the
 *          creating instruction (the top-level `pot_open`, 55, or `house_pot_open`, 56) and its accounts beside the
 *          event, keyed by the event's signature and instruction (`pot_contents`). A name is served only when the content
 *          hash rebuilt from those bytes and the event's own fields (the SDK's `potExpandedContent`, `potStoredSubjects`
 *          and `potContentHash`, mirrors of `pots/content.rs`) equals `PotOpened.content_hash`; a subject that reads an
 *          account (a pool, a counter, a curve) takes it from the accounts after the instruction's listed slots, and the
 *          hash is what tells which window of them is right. Anything else is `null`, never a guess. The operator keys
 *          are not in the hash: they are the instruction's own arguments, true because the instruction ran.
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the pot)
 *
 * [PROP] The table is additive, as `cake_contents`: a new file creates it with the schema, a schema-5 file gains it at
 * its first writable open, and a reader of an older file finds none and serves `null` names.
 */
import type { Database } from "bun:sqlite";
import { getBase58Encoder, type Address } from "@solana/kit";
import {
  accountKeysOf,
  potContentHash,
  potExpandedContent,
  potStoredSubjects,
  PROGRAM_ID,
  SubjectSource,
  type Cluster,
  type PotAsk,
  type RpcTransaction,
  type StoredSubject,
} from "@brot/sdk/read";

import {
  getHousePotOpenInstructionDataDecoder,
  getPotOpenInstructionDataDecoder,
} from "../../../packages/sdk/src/idl/generated/instructions";
import type { PotOpenedEvent } from "./pot-events";

export const POT_OPEN = 55;
export const HOUSE_POT_OPEN = 56;

export const SCHEMA_POT_CONTENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS pot_contents (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, pot TEXT NOT NULL, data TEXT NOT NULL, accounts TEXT NOT NULL,
    PRIMARY KEY (signature, ix_index))`,
];
export const REBUILDABLE_POT_CONTENTS = [
  { table: "pot_contents", columns: "*", order: "signature, ix_index" },
] as const;

/** What the ingest keeps of an opening: its data (base58) and the instruction's accounts, in order. */
export type KeptOpening = { data: string; accounts: string[] };

/** The transaction's top-level instruction `ixIndex`, when it is this program's `pot_open` or `house_pot_open`. */
export function potOpenOf(tx: RpcTransaction, ixIndex: number): KeptOpening | null {
  const list = (tx.transaction.message as { instructions?: readonly unknown[] }).instructions;
  const ix = list?.[ixIndex] as { programIdIndex: unknown; data: unknown; accounts?: unknown } | undefined;
  const keys = accountKeysOf(tx);
  if (!ix || typeof ix.data !== "string" || keys[Number(ix.programIdIndex)] !== PROGRAM_ID) return null;
  const first = getBase58Encoder().encode(ix.data)[0];
  if (first !== POT_OPEN && first !== HOUSE_POT_OPEN) return null;
  const accounts = Array.isArray(ix.accounts) ? (ix.accounts as unknown[]).map((i) => keys[Number(i)] ?? "") : [];
  return { data: ix.data, accounts };
}

const hasTable = (db: Database) =>
  db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pot_contents'").get() !== null;

/** The kept opening beside the `PotOpened` at (`signature`, `ixIndex`); null when none is kept. */
export function storedPotOpen(db: Database, signature: string, ixIndex: number): KeptOpening | null {
  if (!hasTable(db)) return null;
  const row = db
    .query("SELECT data, accounts FROM pot_contents WHERE signature = ? AND ix_index = ?")
    .get(signature, ixIndex) as { data: string; accounts: string } | null;
  if (row === null) return null;
  try {
    return { data: row.data, accounts: JSON.parse(row.accounts) as string[] };
  } catch {
    return null;
  }
}

/** A pot opening as decoded: its question, its two operator keys on a house pot, and the slots it lists. */
export type DecodedOpening = { ask: PotAsk; operators: string[] | null; listed: number };

/** The slots each opening lists before its subjects' accounts (interface.rs): `pot_open` 11, `house_pot_open` 10. */
const LISTED: Record<number, number> = { [POT_OPEN]: 11, [HOUSE_POT_OPEN]: 10 };
const ZERO = "11111111111111111111111111111111";

/** The kept bytes as an ask; null when they do not decode as one of the two openings. */
export function decodeOpening(kept: KeptOpening): DecodedOpening | null {
  try {
    const bytes = new Uint8Array(getBase58Encoder().encode(kept.data));
    const house = bytes[0] === HOUSE_POT_OPEN;
    const d = house
      ? getHousePotOpenInstructionDataDecoder().decode(bytes)
      : getPotOpenInstructionDataDecoder().decode(bytes);
    const q = d.asked;
    const ask: PotAsk = {
      ...{ format: q.format, answerCount: q.answerCount, deadlineAt: q.content.deadlineAt },
      ...{ epochStart: q.content.epochStart, epochEnd: q.content.epochEnd, orderDesc: q.content.orderDesc },
      values: [...q.content.values],
      subjects: q.subjects.slice(0, q.subjectCount).map((s) => ({ ...s })),
    };
    const operators = "operators" in d ? d.operators.map(String).filter((a) => a !== ZERO) : null;
    return { ask, operators, listed: LISTED[bytes[0]!] ?? 0 };
  } catch {
    return null;
  }
}

const reads = (source: SubjectSource) => source !== SubjectSource.PythPrice && source !== SubjectSource.Clock;
const same = (a: Uint8Array, b: ArrayLike<number>) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * The ask with each account-reading subject's account found: the window of the accounts after the instruction's listed
 * slots (and after up to four live price accounts) whose content hash is the event's. Null when none rebuilds it.
 */
export function verifiedAsk(
  opened: PotOpenedEvent,
  d: DecodedOpening,
  accounts: readonly string[],
  cluster: Cluster,
): { ask: PotAsk; subjects: StoredSubject[] } | null {
  const c = opened.data;
  const subjects = d.ask.subjects;
  if (d.ask.format !== c.format || d.ask.answerCount !== c.answerCount || subjects.length !== c.subjectCount)
    return null;
  const needs = subjects.flatMap((s, i) => (reads(s.source) ? [i] : []));
  const rest = accounts.slice(d.listed);
  for (let offset = 0; offset <= Math.max(0, Math.min(rest.length - needs.length, 8)); offset++) {
    if (rest.length - offset < needs.length) return null;
    const ask: PotAsk = {
      ...d.ask,
      subjects: subjects.map((s, i) => {
        const at = needs.indexOf(i);
        return at === -1 ? s : { ...s, account: rest[offset + at] as Address };
      }),
    };
    try {
      const stored = potStoredSubjects(ask, cluster);
      const hash = potContentHash(ask, potExpandedContent(ask, c.currency, c.opensAt), stored);
      if (same(hash, c.contentHash)) return { ask, subjects: stored };
    } catch {
      return null; // a feed index past the list, a malformed value: nothing is named
    }
    if (needs.length === 0) return null;
  }
  return null;
}

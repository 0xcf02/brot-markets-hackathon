/**
 * Purpose: a kind 19 Cake's content as its `cake_create` signed it (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1, 6.2, 6.3
 *          and 8.2; Sprint 48, lane qs), for what `CakeCreated` does not carry: each subject's duel group, `order_desc`,
 *          F2's line and a pool question's two epochs, so the Cake route names a closed duel once its Cake is released.
 *          The ingest keeps the creating instruction's bytes (base58) beside its `CakeCreated`, keyed by the event's
 *          signature and instruction (`cake_contents`; found only when that instruction is this program's top-level
 *          `cake_create`, 53). The route reads them back only when the content hash rebuilt from those bytes and the
 *          event's own fields (its opening minute, its subjects' feeds and pools; the SDK's `expandedContent` and
 *          `cakeContentHash`, mirrors of `content.rs`) equals the event's `content_hash`: what it serves is then the
 *          Cake's, and anything else is `null`, never a guess.
 * Version: 0.1.0
 * Sprint:  48 (lane qs: Sprint 47's open items, the Cake route for the site)
 *
 * [PROP] The table is additive, as the skipped events' (db/skipped.ts): a new file creates it with the schema and a
 * schema-5 file gains it at its first writable open, so the release needs no rebuild. No Cake exists before kind 19 is
 * switched on, so no stored `CakeCreated` lacks its row; a reader of an older file finds no table and serves `null`.
 */
import type { Database } from "bun:sqlite";
import {
  fixDecoderSize,
  getAddressDecoder,
  getArrayDecoder,
  getBase58Encoder,
  getBooleanDecoder,
  getBytesDecoder,
  getI128Decoder,
  getI64Decoder,
  getStructDecoder,
  getU64Decoder,
  getU8Decoder,
  type Address,
} from "@solana/kit";
import {
  accountKeysOf,
  cakeContentHash,
  expandedContent,
  PROGRAM_ID,
  SubjectSource,
  type DecodedEvent,
  type RpcTransaction,
  type StoredSubject,
} from "@brot/sdk/read";

/** `cake_create`'s discriminator (instructions/interface.rs; pinned to the Codama client in the tests). */
export const CAKE_CREATE = 53;
const ZERO = "11111111111111111111111111111111" as Address;

export const SCHEMA_CAKE_CONTENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS cake_contents (
    signature TEXT NOT NULL, ix_index INTEGER NOT NULL, cake TEXT NOT NULL, data TEXT NOT NULL,
    PRIMARY KEY (signature, ix_index))`,
];
export const REBUILDABLE_CAKE_CONTENTS = [
  { table: "cake_contents", columns: "*", order: "signature, ix_index" },
] as const;

/** The data (base58) of the transaction's top-level instruction `ixIndex` when it is this program's `cake_create`. */
export function cakeCreateData(tx: RpcTransaction, ixIndex: number): string | null {
  const list = (tx.transaction.message as { instructions?: readonly unknown[] }).instructions;
  const ix = list?.[ixIndex] as { programIdIndex: unknown; data: unknown } | undefined;
  if (!ix || typeof ix.data !== "string" || accountKeysOf(tx)[Number(ix.programIdIndex)] !== PROGRAM_ID) return null;
  return getBase58Encoder().encode(ix.data)[0] === CAKE_CREATE ? ix.data : null;
}

/** `cake_create`'s arguments up to its subjects (instructions/cakes/arguments.rs; enums as their byte). */
const ARGS = getStructDecoder([
  ["discriminator", getU8Decoder()],
  ["format", getU8Decoder()],
  ["subjectCount", getU8Decoder()],
  ["answerCount", getU8Decoder()],
  [
    "content",
    getStructDecoder([
      ["deadlineAt", getI64Decoder()],
      ["epochStart", getU64Decoder()],
      ["epochEnd", getU64Decoder()],
      ["currency", getU8Decoder()],
      ["orderDesc", getBooleanDecoder()],
      ["line", getI128Decoder()],
      ["minGap", getI128Decoder()],
      ["mint", getAddressDecoder()],
      ["ruleHash", fixDecoderSize(getBytesDecoder(), 32)],
    ]),
  ],
  [
    "subjects",
    getArrayDecoder(
      getStructDecoder([
        ["source", getU8Decoder()],
        ["field", getU8Decoder()],
        ["group", getU8Decoder()],
        ["direction", getU8Decoder()],
        ["feedIndex", getU8Decoder()],
      ]),
      { size: 10 },
    ),
  ],
]);

/** What the route serves of a Cake's content: each used subject's group, `order_desc`, F2's line, the epochs. */
export type CakeContentFacts = {
  groups: number[];
  orderDesc: boolean;
  line: bigint;
  epochStart: bigint;
  epochEnd: bigint;
};

type Created = Extract<DecodedEvent, { name: "CakeCreated" }>["data"];

const same = (a: Uint8Array, b: ArrayLike<number>) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The content `data` names, only when it rebuilds `created`'s content hash; `null` otherwise. */
export function contentOf(created: Created, data: string): CakeContentFacts | null {
  let a: ReturnType<typeof ARGS.decode>;
  try {
    a = ARGS.decode(getBase58Encoder().encode(data));
  } catch {
    return null;
  }
  const counts = { format: created.format, subjectCount: created.subjectCount, answerCount: created.answerCount };
  if (a.discriminator !== CAKE_CREATE || a.format !== counts.format || a.subjectCount !== counts.subjectCount)
    return null;
  if (a.answerCount !== counts.answerCount || counts.subjectCount > created.subjects.length) return null;
  const c = a.content;
  const content = expandedContent(
    { format: counts.format, subjects: [], ...c, ruleHash: Uint8Array.from(c.ruleHash) },
    created.opensAt,
  );
  const subjects: StoredSubject[] = created.subjects.slice(0, counts.subjectCount).map((s, i) => {
    const price = s.source === SubjectSource.PythPrice;
    return {
      ...{ source: s.source, group: a.subjects[i]!.group },
      account: price ? ZERO : getAddressDecoder().decode(s.key),
      feedId: price ? Uint8Array.from(s.key) : new Uint8Array(32),
    };
  });
  if (!same(cakeContentHash(counts, content, subjects), created.contentHash)) return null;
  const groups = subjects.map((s) => s.group);
  return { groups, orderDesc: c.orderDesc, line: c.line, epochStart: c.epochStart, epochEnd: c.epochEnd };
}

const hasTable = (db: Database) =>
  db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cake_contents'").get() !== null;

/** The stored `cake_create` data beside the `CakeCreated` at (`signature`, `ixIndex`); null when none is kept. */
export function storedCakeCreate(db: Database, signature: string, ixIndex: number): string | null {
  if (!hasTable(db)) return null;
  const row = db
    .query("SELECT data FROM cake_contents WHERE signature = ? AND ix_index = ?")
    .get(signature, ixIndex) as { data: string } | null;
  return row?.data ?? null;
}

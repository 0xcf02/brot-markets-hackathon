/**
 * Purpose: kind 19's question key as the program computes it (QUESTION-FORMATS-SPEC 1.0.3 sections 4.1, 5.3 and 8.2;
 *          programs/brot-markets/src/instructions/cakes/content.rs): the compact content a `cake_create` signs, expanded
 *          to the canonical 370 bytes the Cake stores (`expand_into`: `opens_at` the opening's minute, every field the
 *          compact form leaves out zero), the stored subjects (a price by the feed id its index names, a stake pool by
 *          its account), the content hash (`content_hash`) and `sha256(19, content_hash, currency)` (`cake_question_key`).
 *          tests/sdk/cake-key.test.ts replays tests/vectors/cake-question-keys.json and pins each body.
 * Version: 0.1.0
 * Sprint:  47 (lane qw)
 *
 * The hash's preimage, byte for byte: `format`, `subject_count`, `answer_count`; `opens_at` on the question grid (300 s;
 * zero for a level format or a Cake on stake pools); `deadline_at` (zero for a Cake on stake pools, whose E0 and E1 fix
 * the period); the content's other 354 bytes as stored; the ten subjects' 68 bytes each, the unused ones zero.
 */
import type { Address } from "@solana/kit";

import { getCakeContentEncoder, getCakeSubjectEncoder, type CakeContentArgs } from "../idl/generated/types";
import { Direction, Format, ReaderKind, SubjectSource } from "../idl/generated/types";
import { hexToBytes } from "./bytes";
import { isCounterSource } from "./chain/counters";
import type { Cluster } from "./clusters";
import { feedsOf } from "./feeds";
import { sha256 } from "./math/sha256";

/** The opening's grid (`MINUTE_GRID_SECS`) and the question grid (`QUESTION_GRID_SECS`), seconds. */
export const MINUTE_GRID_SECS = 60n;
export const QUESTION_GRID_SECS = 300n;
const ZERO_ADDRESS = "11111111111111111111111111111111" as Address;

/** `on_grid`: `at` rounded down to `grid` (`rem_euclid`, so a negative time rounds down too). */
export const onGrid = (at: bigint, grid: bigint): bigint => at - (((at % grid) + grid) % grid);

/** One subject as a Cake stores it. */
export type StoredSubject = {
  source: SubjectSource;
  group: number;
  account: Address;
  feedId: Uint8Array;
  /** Sprint 51: the marks a pot's race, when, how many and ranking store with each subject (`shape_new::mark_subjects`); zero otherwise. */
  field?: number;
  direction?: Direction;
};

/** What a two-answer question's opening names (the compact content's fields, and its subjects). */
export type CakeQuestion = {
  format: Format;
  subjects: readonly {
    source: SubjectSource;
    group?: number;
    feedIndex?: number;
    pool?: Address;
    /**
     * A counter subject's field (Sprint 54, sources 6, 8 and 11): the counter its pool or vault is read at; a ledger subject's (Sprint 55, source
     * 13): its rule's slot on `LedgerRules`' allowlist (`LEDGER_RULE`); zero for any other. `pool` is the program a by-program rule names.
     */
    field?: number;
  }[];
  deadlineAt: bigint;
  epochStart?: bigint;
  epochEnd?: bigint;
  currency?: number;
  orderDesc?: boolean;
  line?: bigint;
  minGap?: bigint;
  mint?: Address;
  ruleHash?: Uint8Array;
  answerCount?: number;
};

const POOLS: readonly SubjectSource[] = [SubjectSource.StakePoolYield, SubjectSource.StakePoolSize];

/** The subjects as `subjects.rs` stores them: a price's feed id from the cluster's list, a pool's account. */
export function storedSubjects(q: CakeQuestion, cluster: Cluster): StoredSubject[] {
  return q.subjects.map((s) => {
    const price = s.source === SubjectSource.PythPrice;
    const entry = price ? feedsOf(cluster)[s.feedIndex ?? 0] : undefined;
    if (price && !entry) throw new RangeError(`feed ${s.feedIndex} is past the ${cluster} list (FeedNotOnList)`);
    return {
      source: s.source,
      group: s.group ?? 0,
      account: price ? ZERO_ADDRESS : (s.pool ?? ZERO_ADDRESS),
      feedId: price ? hexToBytes(entry![0]) : new Uint8Array(32),
      // A counter subject stores its field (`counters_birth::at_birth`) and hashes it, a ledger subject its rule slot (`ledger_birth::at_birth`);
      // every other Cake subject stores none.
      ...((isCounterSource(s.source) || s.source === SubjectSource.Ledger) && s.field ? { field: s.field } : {}),
    };
  });
}

/** `expand_into`: the canonical content of `q` opened at chain time `now`. */
export function expandedContent(q: CakeQuestion, now: bigint): CakeContentArgs {
  return {
    opensAt: onGrid(now, MINUTE_GRID_SECS),
    deadlineAt: q.deadlineAt,
    epochStart: q.epochStart ?? 0n,
    epochEnd: q.epochEnd ?? 0n,
    currency: q.currency ?? 0,
    orderDesc: q.orderDesc ?? false,
    line: q.line ?? 0n,
    bounds: Array<bigint>(7).fill(0n),
    targets: Array<bigint>(4).fill(0n),
    threshold: 0n,
    minGap: q.minGap ?? 0n,
    guessMin: 0n,
    guessMax: 0n,
    guessStep: 0n,
    mint: q.mint ?? ZERO_ADDRESS,
    ruleHash: q.ruleHash ?? new Uint8Array(32),
  };
}

/** `hashes_opening`: every F2 and F3 of this build is measured from a baseline. */
const hashesOpening = (format: Format) => format === Format.OverUnder || format === Format.Duel;

/**
 * `content_hash` (module documentation); a pot's (`pots/content.rs`) is the same bytes with its own `measured` (the
 * formats whose opening enters the hash: ./pot-key.ts).
 */
export function cakeContentHash(
  counts: { format: Format; subjectCount: number; answerCount: number },
  content: CakeContentArgs,
  subjects: readonly StoredSubject[],
  measured: (format: Format) => boolean = hashesOpening,
): Uint8Array {
  const pool = subjects[0] !== undefined && POOLS.includes(subjects[0].source);
  const opens = measured(counts.format) && !pool ? onGrid(BigInt(content.opensAt), QUESTION_GRID_SECS) : 0n;
  const deadline = pool ? 0n : BigInt(content.deadlineAt);
  const time = new Uint8Array(16);
  const view = new DataView(time.buffer);
  view.setBigInt64(0, opens, true);
  view.setBigInt64(8, deadline, true);
  const rest = getCakeContentEncoder().encode(content).subarray(16);
  const subject = getCakeSubjectEncoder();
  const ten = Array.from({ length: 10 }, (_, i) => {
    const s = subjects[i];
    if (!s) return new Uint8Array(68);
    return subject.encode({
      ...s,
      field: s.field ?? 0,
      direction: s.direction ?? Direction.Above,
      account: s.account,
      feedId: s.feedId,
    });
  });
  const parts = [Uint8Array.of(counts.format, counts.subjectCount, counts.answerCount), time, rest, ...ten];
  const message = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    message.set(part, at);
    at += part.length;
  }
  return sha256(message);
}

/** `cake_question_key`: `sha256(19, content_hash, currency)`. */
export const cakeQuestionKey = (contentHash: Uint8Array, currency: number): Uint8Array => {
  if (contentHash.length !== 32) throw new RangeError("a content hash is 32 bytes");
  const message = new Uint8Array(34);
  message[0] = ReaderKind.CakeAnswer;
  message.set(contentHash, 1);
  message[33] = currency;
  return sha256(message);
};

/** The key a kind 19 opening of `q` at chain time `now` makes on `cluster`: its marker's seed. */
export function cakeKeyOf(q: CakeQuestion, now: bigint, cluster: Cluster): Uint8Array {
  const subjects = storedSubjects(q, cluster);
  const counts = { format: q.format, subjectCount: q.subjects.length, answerCount: q.answerCount ?? 2 };
  return cakeQuestionKey(cakeContentHash(counts, expandedContent(q, now), subjects), q.currency ?? 0);
}

/**
 * Purpose: the question key of V5-PROGRAM-SPEC section 5.9, as the program computes it
 *          (programs/brot-markets/src/math/question.rs): `sha256(kind, direction, metric_account, target,
 *          deadline − deadline mod grid, epoch, currency)`, the seed of the campaign's `QuestionMarker`; for the epoch
 *          kinds (StakePoolTvlAtLeast, StakeAtLeast and, on the devnet build, StakeShareAtLeast) `sha256(kind,
 *          direction, metric_account, target, epoch, currency)`, without the deadline (a founder decision, 2026-10-25,
 *          the audit's F-2; V5 spec 1.0.2 section 5.9; QUESTION-FORMATS-SPEC 1.0.2 section 5.3 for kind 10).
 * Version: 0.0.4 (Sprint 47: kind 19's key, its Cake's content hash; 0.0.3, Sprint 46: kind 10 is measured by its
 *          epoch, `measured_by_epoch`; 0.0.2, Sprint 24's review: the epoch kinds' key leaves out the deadline)
 * Sprint:  24 (one campaign per question); 46; 47
 *
 * The bytes, in order [PROP: the specification names the fields, not their encoding]: the kind, the direction and the
 * currency as their enum bytes, the metric account's 32 bytes, the target as i128 little-endian, the deadline on the
 * grid as i64 little-endian (left out for an epoch kind) and the epoch as u64 little-endian: 67 bytes, or 59. Two
 * openings whose deadlines fall in the same grid step ask the same question; an epoch kind's ask it whatever their
 * deadlines; targets are compared exactly.
 */
import { getAddressEncoder, type Address } from "@solana/kit";

import { ReaderKind } from "../constants";
import { refuse } from "../errors";
import { argI128, argI64, argU32, argU64 } from "./integers";
import { sha256 } from "./sha256";
import { cakeQuestionKey } from "../cake-key";

/** What a question is made of: the fields of an opening that decide its answer. */
export type Question = {
  kind: number;
  direction: number;
  metricAccount: Address | string;
  target: bigint;
  deadlineAt: bigint;
  epoch: bigint;
  /** `Currency`: 0 `Sol` until V1. */
  currency: number;
  /** Sprint 47, kind 19: its Cake's content hash (../cake-key.ts), which its key hashes in place of the rest. */
  contentHash?: Uint8Array;
};

/** `deadline − deadline mod grid`, rounded down (Euclid, as `rem_euclid`); `MathOverflow` for a zero grid. */
export function deadlineOnGrid(deadlineAt: bigint, gridSecs: number): bigint {
  argI64(deadlineAt, "deadlineAt");
  argU32(gridSecs, "gridSecs");
  if (gridSecs === 0) return refuse("MathOverflow");
  const grid = BigInt(gridSecs);
  const rest = ((deadlineAt % grid) + grid) % grid;
  return deadlineAt - rest;
}

function littleEndian(value: bigint, bytes: number): Uint8Array {
  const out = new Uint8Array(bytes);
  let rest = BigInt.asUintN(bytes * 8, value);
  for (let i = 0; i < bytes; i++) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

const byte = (value: number, what: string) => {
  if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError(`${what} is not a byte`);
  return Uint8Array.of(value);
};

/**
 * The kinds read in a named epoch (`ReaderKind::measured_by_epoch`): they take an `epoch` argument, their entries lock
 * when it starts, and their key leaves out the deadline. Today's two, and kind 10 (the devnet build's, a gated early
 * return in state/enums/kind.rs: the mainnet build has no kind 10, refused at row 1 first).
 */
const EPOCH_KINDS: readonly number[] = [
  ReaderKind.StakePoolTvlAtLeast,
  ReaderKind.StakeAtLeast,
  ReaderKind.StakeShareAtLeast,
];

/** `ReaderKind::measured_by_epoch`. */
export const measuredByEpoch = (kind: number): boolean => EPOCH_KINDS.includes(kind);

/** The question key: 32 bytes, the marker's seed. */
export function questionKey(question: Question, gridSecs: number): Uint8Array {
  // Sprint 47 (section 5.3): kind 19's key is `sha256(19, content_hash, currency)`, read from its Cake.
  if (question.kind === ReaderKind.CakeAnswer) {
    if (!question.contentHash) throw new RangeError("a kind 19 question names its Cake's content hash");
    return cakeQuestionKey(question.contentHash, question.currency);
  }
  return fieldsQuestionKey(question, gridSecs);
}

/**
 * The key of `question_key` over the opening's fields, every kind but 19. On kind 19 it names an address the program
 * never accepts as its marker (`PdaMismatch`; the Cake's address makes it unique): an opening built without its Cake's
 * content hash puts it there.
 */
export function fieldsQuestionKey(question: Question, gridSecs: number): Uint8Array {
  const byEpoch = measuredByEpoch(question.kind);
  const deadline = byEpoch ? [] : [littleEndian(deadlineOnGrid(question.deadlineAt, gridSecs), 8)];
  const parts = [
    byte(question.kind, "kind"),
    byte(question.direction, "direction"),
    Uint8Array.from(getAddressEncoder().encode(question.metricAccount as Address)),
    littleEndian(argI128(question.target, "target"), 16),
    ...deadline,
    littleEndian(argU64(question.epoch, "epoch"), 8),
    byte(question.currency, "currency"),
  ];
  const message = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    message.set(part, at);
    at += part.length;
  }
  return sha256(message);
}

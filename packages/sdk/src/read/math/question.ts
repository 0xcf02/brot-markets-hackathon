/**
 * Purpose: the question key of V5-PROGRAM-SPEC section 5.9, as the program computes it
 *          (programs/brot-markets/src/math/question.rs): `sha256(kind, direction, metric_account, target,
 *          deadline − deadline mod grid, epoch, currency)`, the seed of the campaign's `QuestionMarker`; for the two
 *          epoch kinds (StakePoolTvlAtLeast, StakeAtLeast) `sha256(kind, direction, metric_account, target, epoch,
 *          currency)`, without the deadline (Ronaldo, 2026-10-25, the audit's F-2; spec 1.0.2 section 5.9).
 * Version: 0.0.2 (Sprint 24's review: the epoch kinds' key leaves out the deadline)
 * Sprint:  24 (one campaign per question)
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

/** The two kinds read in a named epoch (`ReaderKind::measured_by_epoch`): their key leaves out the deadline. */
const EPOCH_KINDS: readonly number[] = [ReaderKind.StakePoolTvlAtLeast, ReaderKind.StakeAtLeast];

/** The question key: 32 bytes, the marker's seed. */
export function questionKey(question: Question, gridSecs: number): Uint8Array {
  const byEpoch = EPOCH_KINDS.includes(question.kind);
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

/**
 * Purpose: the question key of V5-PROGRAM-SPEC section 5.9, as the program computes it
 *          (programs/brot-markets/src/math/question.rs): `sha256(kind, direction, metric_account, target,
 *          deadline − deadline mod grid, epoch, currency)`, the seed of the campaign's `QuestionMarker`.
 * Version: 0.0.1
 * Sprint:  24 (one campaign per question)
 *
 * The bytes, in order [PROP: the specification names the fields, not their encoding]: the kind, the direction and the
 * currency as their enum bytes, the metric account's 32 bytes, the target as i128 little-endian, the deadline on the
 * grid as i64 little-endian and the epoch as u64 little-endian. Two openings whose deadlines fall in the same grid step
 * ask the same question; targets are compared exactly.
 */
import { getAddressEncoder, type Address } from "@solana/kit";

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

/** The question key: 32 bytes, the marker's seed. */
export function questionKey(question: Question, gridSecs: number): Uint8Array {
  const deadline = deadlineOnGrid(question.deadlineAt, gridSecs);
  const parts = [
    byte(question.kind, "kind"),
    byte(question.direction, "direction"),
    Uint8Array.from(getAddressEncoder().encode(question.metricAccount as Address)),
    littleEndian(argI128(question.target, "target"), 16),
    littleEndian(deadline, 8),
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

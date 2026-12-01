/**
 * Purpose: the optional 64-byte operator trailer of `house_open_campaign`'s data (QUESTION-FORMATS-SPEC 1.0.6 sections 5.3 and
 *          7.9, rule 4): two 32-byte addresses (zero for none) after the arguments' fixed bytes, for a house demonstration of
 *          kinds 9 to 18 only. The program copies them into the campaign's reserve and refuses them at every join
 *          (`OperatorCannotJoin`); any other length, or a trailer on any other kind even all zero, is `BadInstructionData`.
 *          The Codama client does not know it (the IDL's arguments stay the 79 bytes every caller since Sprint 25 encodes).
 *          Mirrors programs/brot-markets/src/instructions/campaigns/house_operators.rs.
 * Version: 0.1.0
 * Sprint:  54 (lane qw; the program's trailer was built in Sprint 53)
 */
import { getAddressEncoder, type Address, type Instruction } from "@solana/kit";

import { SYSTEM_PROGRAM_ID } from "../../read/constants";
import { QUESTION_CONSTANTS as C } from "../../read/questions-constants";

/** The trailer's size: two keys. */
export const OPERATORS_TRAILER_LEN = 64;

/**
 * A kind that may name operators: 9 to 18 (`kind_may_name`). Kind 16 is in that range though it is CLOSED [FD 2026-12-01, D54-10]:
 * the builders still ENCODE a kind 16 opening (a test of the program's own refusal needs the bytes), and the program, the
 * validation, the join lock, the recheck and the signed-bytes summary all refuse or mark it; no screen offers it.
 */
export const kindMayNameOperators = (kind: number): boolean =>
  kind >= C.HOUSE_DEMO_FIRST_KIND && kind <= C.HOUSE_DEMO_LAST_KIND;

/** The trailer for up to two keys, the second slot zero when one is named; throws for a kind that may not name operators. */
export function operatorTrailer(kind: number, operators: readonly Address[]): Uint8Array {
  if (operators.length > 2) throw new RangeError("a house opening names at most two operator keys");
  if (!kindMayNameOperators(kind))
    throw new RangeError("only a house demonstration of kinds 9 to 18 names operator keys");
  const encoder = getAddressEncoder();
  const keys = [operators[0] ?? SYSTEM_PROGRAM_ID, operators[1] ?? SYSTEM_PROGRAM_ID] as Address[];
  const out = new Uint8Array(OPERATORS_TRAILER_LEN);
  keys.forEach((key, i) => out.set(encoder.encode(key), i * 32));
  return out;
}

/** `ix` with the trailer after its data; `ix` itself when no operator is named. */
export function withOperators(ix: Instruction, kind: number, operators?: readonly Address[]): Instruction {
  if (operators === undefined || operators.length === 0) return ix;
  const head = Uint8Array.from(ix.data ?? []);
  const data = new Uint8Array(head.length + OPERATORS_TRAILER_LEN);
  data.set(head);
  data.set(operatorTrailer(kind, operators), head.length);
  return { ...ix, data };
}

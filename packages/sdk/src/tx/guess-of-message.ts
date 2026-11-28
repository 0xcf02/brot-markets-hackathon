/**
 * Purpose: the typed guess a prepared pot join places, read back from the very bytes the wallet signs (Sprint 52's fix round,
 *          coordinator L2, differential L6, red team L2): the compiled message is decompiled from its static keys, its `pot_join` or
 *          `pot_voucher_join` is decoded by the IDL's own decoder, and its `guess` field is the answer, in the feed's own scale. A
 *          review that says "Your guess" says this, never the text that was typed. `null` for a message holding no such join.
 * Version: 0.2.0 (Sprint 53: one join and the exact bytes; 0.1.0)
 * Sprint:  52 (lane qw, fix round); 53
 */
import {
  decompileTransactionMessage,
  getCompiledTransactionMessageDecoder,
  getCompiledTransactionMessageEncoder,
  type ReadonlyUint8Array,
} from "@solana/kit";

import {
  getPotJoinInstructionDataDecoder,
  getPotVoucherJoinInstructionDataDecoder,
} from "../idl/generated/instructions";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { PROGRAM_ID } from "../read/constants";

const sameBytes = (a: ReadonlyUint8Array, b: ReadonlyUint8Array): boolean =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * The guess the ONE pot join of `messageBytes` names, or `null` (Sprint 53, red team L7a): the bytes must be exactly one transaction
 * message (decoded, then encoded again to the same bytes, as `summarizeMessage` holds them) holding exactly one pot join, so a message
 * with a second join, or bytes past the message, answers no guess; the review that says "Your guess" never reads another's.
 */
export function guessOfMessage(messageBytes: ReadonlyUint8Array): bigint | null {
  try {
    const compiled = getCompiledTransactionMessageDecoder().decode(messageBytes);
    if (!sameBytes(getCompiledTransactionMessageEncoder().encode(compiled), messageBytes)) return null;
    const message = decompileTransactionMessage(compiled);
    let found: bigint | null = null;
    let joins = 0;
    for (const ix of message.instructions) {
      if (ix.programAddress !== PROGRAM_ID || ix.data === undefined) continue;
      const decoder =
        ix.data[0] === B.PotJoin
          ? getPotJoinInstructionDataDecoder()
          : ix.data[0] === B.PotVoucherJoin
            ? getPotVoucherJoinInstructionDataDecoder()
            : null;
      if (decoder === null) continue;
      joins += 1;
      const data = decoder.decode(ix.data) as { guess?: bigint | number };
      found = data.guess === undefined ? null : BigInt(data.guess);
    }
    return joins === 1 ? found : null;
  } catch {
    return null;
  }
}

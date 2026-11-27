/**
 * Purpose: the typed guess a prepared pot join places, read back from the very bytes the wallet signs (Sprint 52's fix round,
 *          coordinator L2, differential L6, red team L2): the compiled message is decompiled from its static keys, its `pot_join` or
 *          `pot_voucher_join` is decoded by the IDL's own decoder, and its `guess` field is the answer, in the feed's own scale. A
 *          review that says "Your guess" says this, never the text that was typed. `null` for a message holding no such join.
 * Version: 0.1.0
 * Sprint:  52 (lane qw, fix round)
 */
import {
  decompileTransactionMessage,
  getCompiledTransactionMessageDecoder,
  type ReadonlyUint8Array,
} from "@solana/kit";

import {
  getPotJoinInstructionDataDecoder,
  getPotVoucherJoinInstructionDataDecoder,
} from "../idl/generated/instructions";
import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { PROGRAM_ID } from "../read/constants";

/** The guess the first pot join of `messageBytes` names, or `null`. */
export function guessOfMessage(messageBytes: ReadonlyUint8Array): bigint | null {
  try {
    const message = decompileTransactionMessage(getCompiledTransactionMessageDecoder().decode(messageBytes));
    for (const ix of message.instructions) {
      if (ix.programAddress !== PROGRAM_ID || ix.data === undefined) continue;
      const decoder =
        ix.data[0] === B.PotJoin
          ? getPotJoinInstructionDataDecoder()
          : ix.data[0] === B.PotVoucherJoin
            ? getPotVoucherJoinInstructionDataDecoder()
            : null;
      if (decoder === null) continue;
      const data = decoder.decode(ix.data) as { guess?: bigint | number };
      if (data.guess !== undefined) return BigInt(data.guess);
    }
  } catch {
    return null;
  }
  return null;
}

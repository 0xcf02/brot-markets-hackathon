/**
 * Purpose: what the signed-bytes summary trusts of a house opening's optional operator trailer (QUESTION-FORMATS-SPEC 1.0.6
 *          section 7.9, rule 4): the data is the arguments' fixed size, or that size plus exactly 64 bytes on a kind 9 to 18
 *          (the program refuses any other length, and a trailer on any other kind, even all zero, as `BadInstructionData`), and
 *          the two keys it names are said in words, from the bytes. Mirrors programs/brot-markets/src/instructions/campaigns/
 *          house_operators.rs; ./builders/house-operators.ts writes the trailer.
 * Version: 0.2.0 (Sprint 55's fix round: the keys by slot, no role beside them; 0.1.0)
 * Sprint:  54 (lane qw); 55
 */
import { getAddressDecoder } from "@solana/kit";

import { BrotMarketsInstruction as B } from "../idl/generated/programs";
import { operatorSlotsText } from "../read/demo-operators";
import { OPERATORS_TRAILER_LEN, kindMayNameOperators } from "./builders/house-operators";
import { ledgerPostFormProblem } from "./summary-cake-ledger";
import { DATA_SIZE } from "./summary-sizes";

/**
 * Why `data` is not the size instruction `type` takes (`d` its arguments), or `null`; only a house opening may carry the 64-byte
 * trailer, and only on a kind 9 to 18.
 */
export function dataSizeProblem(
  type: B,
  d: Record<string, any>,
  size: number,
  data: ArrayLike<number> | undefined,
): string | null {
  const length = data?.length;
  if (length === size) return type === B.LedgerPost ? ledgerPostFormProblem(data) : null;
  if (type === B.HouseOpenCampaign && length === size + OPERATORS_TRAILER_LEN) {
    const may = kindMayNameOperators(Number(d.kind));
    return may ? null : "an operator trailer rides only a house opening of kinds 9 to 18 (BadInstructionData)";
  }
  return "the data is not the instruction's size";
}

/** The operator keys a house opening's trailer names, in words, by slot; empty without one. They are refused at every entry. */
export function operatorsText(data: ArrayLike<number> | undefined): string {
  const size = DATA_SIZE[B.HouseOpenCampaign]!;
  if (!data || data.length !== size + OPERATORS_TRAILER_LEN) return "";
  const decoder = getAddressDecoder();
  const bytes = Uint8Array.from(data).slice(size);
  const said = operatorSlotsText([decoder.decode(bytes.slice(0, 32)), decoder.decode(bytes.slice(32))]);
  return said === ""
    ? "; names no operator key"
    : `; names ${said}, refused at every entry together with the house opener, the opener, the admin and the team`;
}

/**
 * Purpose: a kind 19 Cake as the LiteSVM tests read it (QUESTION-FORMATS-SPEC 1.0.3 section 4.1): decoded with the
 *          kit's own layout (./structs-questions.ts, held to the IDL by ./idl.test.ts), and the two record marks the
 *          program keeps in its reserve (`state/cake/access.rs`: a stale price record, a changed exponent), and a Cake
 *          rewritten in place for a test that needs a record the program would not write (an `info_at`, a state).
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19)
 */
import type { Address } from "@solana/kit";

import { decode, encode } from "./layouts";
import * as P from "./program";
import { accountData, type World } from "./setup";
import { CAKE } from "./structs-questions";

/** Where the reserve starts in the 2,048-byte Cake: its last 107 bytes. */
export const CAKE_RESERVE_AT = 2_048 - 107;

export const readCake = (w: World, cake: Address): Record<string, any> => decode(CAKE, accountData(w, cake));

/** The reserve's two masks, bit `2 × subject` the baseline and `+ 1` the measure. */
export function cakeMarks(w: World, cake: Address) {
  const data = accountData(w, cake);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    stale: view.getUint32(CAKE_RESERVE_AT, true),
    exponentChanged: view.getUint32(CAKE_RESERVE_AT + 4, true),
  };
}

/** Rewrites `cake`'s fields named in `changes` in place, every other byte as stored. */
export function patchCake(w: World, cake: Address, changes: Record<string, unknown>) {
  const account = w.client.svm.getAccount(cake);
  if (!account.exists) throw new Error("no Cake there");
  const fields = { ...decode(CAKE, account.data), ...changes };
  const bytes = encode(CAKE, fields);
  const data = new Uint8Array(account.data);
  data.set(bytes.subarray(0, CAKE_RESERVE_AT), 0);
  w.client.svm.setAccount({
    address: cake,
    data,
    executable: false,
    lamports: account.lamports,
    programAddress: P.PROGRAM_ID,
    space: BigInt(data.length),
  });
}

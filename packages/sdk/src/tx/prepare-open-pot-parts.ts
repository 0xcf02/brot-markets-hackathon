/**
 * Purpose: the small helpers of a pot's opening preparation (./prepare-open-pot.ts, split from it in Sprint 52's fix round to keep
 *          both under 200 lines): the shape of an account the opening is checked against, the opening's key at a chain time, and the
 *          landing check (an opening that passed now but would not land as prepared a margin later is `CAKE_TRY_AGAIN`).
 * Version: 0.1.0
 * Sprint:  49 (lane qw); 52
 */
import { bytesToHex } from "../read/bytes";
import { SYSTEM_PROGRAM_ID } from "../read/constants";
import type { SolanaRpc } from "../read/rpc";
import type { Currency } from "../read/constants";
import type { PotAsk } from "../read/pot-ask";
import { potKeyOf } from "../read/pot-key";
import { validatePotOpen, type PotOpenCheck, type PotOpenCheckInput } from "../read/validate/pot-open";
import { CAKE_TRY_AGAIN, laterChain } from "./cake-landing";
import { readAt } from "./prepare-open-reads";

type Checked = Extract<PotOpenCheck, { ok: true }>;

export const shape = (x: { account: { owner: string; data: Uint8Array } | null }) =>
  x.account ? { owner: x.account.owner, dataLength: x.account.data.length } : null;

/** The opening's key at chain time `now`; `null` when a subject names no listed feed (the checks refuse it). */
export function keyAt(ask: PotAsk, currency: Currency, now: bigint): Uint8Array | null {
  try {
    return potKeyOf(ask, currency, now, "devnet");
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** `CAKE_TRY_AGAIN` when an opening that passed now would not land as prepared a margin later, else `null`. */
export async function landingProblem(input: PotOpenCheckInput, now: Checked): Promise<string | null> {
  // The later time at the fastest pace the program assumes, the epoch the next one when the slot reaches its first (a Clock question).
  const chain = laterChain(input.chain, input.pace ?? undefined);
  const later = await validatePotOpen({ ...input, chain, readPriceAt: input.chain });
  return later.ok && bytesToHex(later.questionKey) === bytesToHex(now.questionKey) ? null : CAKE_TRY_AGAIN;
}

/**
 * Each subject's own account as it stands (a curve, a pool or a vault the opening passes first after the listed slots); one that is not
 * there reads as an empty account of the System Program's, which the program refuses as it refuses any account that is not the reader's.
 */
export async function subjectAccounts(rpc: SolanaRpc, ask: PotAsk) {
  return Promise.all(
    ask.subjects.map(async (s) => {
      if (!s.account) return null;
      const got = (await readAt(rpc, s.account)).account;
      return got ?? { address: s.account, owner: SYSTEM_PROGRAM_ID, data: new Uint8Array(0) };
    }),
  );
}

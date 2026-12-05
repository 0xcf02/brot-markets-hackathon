/**
 * Purpose: `reread_campaign`, stage 1 of a contest (TP 3.4.7), built by the Codama client: any wallet, at the top
 *          level only, runs the campaign's reading again. The same reading pays out with the stored result, but only
 *          from stage 1's deadline on, 24 hours after the contest opened (`RereadBeforeTimelock` before it: the
 *          founder's answer to D2); a different one, or a reader that cannot decide now, opens stage 2 at once (48
 *          hours for the admin, counted from stage 1's deadline at the latest).
 * Version: 0.1.3 (Sprint 47: kind 19's extra price proofs; 0.1.2, D2: a matching re-read's 24-hour wait; review fix F9:
 *          no proof offered unless the caller passes one)
 * Sprint:  14 (lane L14B); 47
 *
 * The proof slot is the resolution's. Unless the caller passes a proof, it holds the program's own address, which
 * the program reads as "no proof offered" (`reread_campaign.rs`): a price campaign inside its proof window then reads
 * as not decidable now, and escalates. A proof passed is read only there, and a proof the reader refuses refuses the
 * re-read with the reader's error (review fix F4). After the deadline's 60 s the program reads only the sponsored
 * account, and the other kinds never read the slot. It never writes a new result.
 *
 * Kind 19 (Sprint 47, QUESTION-FORMATS-SPEC 1.0.3 sections 5.3 and 7.8; readers/cake_reread.rs): a price Cake's
 * records are proven again in subject order, each baseline before its measure, the proof slot first, then up to four
 * extra proofs after the six listed slots, read-only (an F3 price duel's two baselines and two measures). No other
 * kind takes them, and the summary trusts them only on a campaign the screen read as kind 19.
 */
import { AccountRole, type Address, type Instruction } from "@solana/kit";

import { getRereadCampaignInstruction } from "../idl/generated/instructions";
import { PROGRAM_ID } from "../read/constants";
import { configAddress } from "../read/pdas";

/** The most extra proofs a kind 19 re-read takes after the listed slots (section 5.3). */
export const REREAD_EXTRA_PROOFS_MAX = 4;

/**
 * `reread_campaign`: the campaign (contested, stage 1), its locked metric account and, for a price YES, a proof; on kind
 * 19, its Cake's further price proofs after the listed slots (`extraProofs`, at most four).
 */
export async function buildRereadCampaign(a: {
  campaign: Address;
  metricAccount: Address;
  proofAccount?: Address;
  extraProofs?: readonly Address[];
}): Promise<Instruction> {
  const extra = a.extraProofs ?? [];
  if (extra.length > REREAD_EXTRA_PROOFS_MAX)
    throw new RangeError(`a kind 19 re-read takes at most ${REREAD_EXTRA_PROOFS_MAX} extra proofs`);
  const ix = getRereadCampaignInstruction({
    campaign: a.campaign,
    config: await configAddress(),
    metricAccount: a.metricAccount,
    proofAccount: a.proofAccount ?? PROGRAM_ID,
  });
  const metas = extra.map((address) => ({ address, role: AccountRole.READONLY }));
  return metas.length === 0 ? ix : { ...ix, accounts: [...(ix.accounts ?? []), ...metas] };
}

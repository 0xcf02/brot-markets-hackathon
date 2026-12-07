/**
 * Purpose: builders for the ten instructions of Sprint 04, with the accounts in the frozen order of
 *          programs/brot-markets/src/instructions/interface.rs. The bodies are lanes A, C and D's; the
 *          builders exist now so the freeze can be checked against the IDL.
 * Version: 0.0.4 (Sprint 58: the three team acts are async and name the signer's Entry PDA at slot 3, `entry` overriding it for a
 *          test of a wrong address; 0.0.3, Sprint 27: `settle_entry`'s fee vault; 0.0.2, `team_open_contest`'s byte, the second review's S1)
 * Sprint:  04 (contract freeze); 14 (lane L14B); 27; 58
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { encode } from "./layouts";
import * as P from "./program";
import * as S from "./structs";
import * as SL from "./structs-14-15";
import { data, eventSlots, ix, ro, rw, signer } from "./instructions";

/** Sprint 58, the team-act lock: slot 3 of each team act, the signer's Entry PDA of the campaign unless `entry` names another. */
const entryOf = async (team: TransactionSigner, campaign: Address, entry?: Address) =>
  ro(entry ?? (await P.entryPda(campaign, team.address)));

/** Lane A: a team key ends the window at once (the snapshot runs with it). */
export async function teamConfirmResultIx(
  team: TransactionSigner,
  config: Address,
  campaign: Address,
  entry?: Address,
): Promise<Instruction> {
  const slots = [signer(team), rw(config), rw(campaign), await entryOf(team, campaign, entry), ...eventSlots()];
  return ix(slots, data(P.IX.TEAM_CONFIRM_RESULT));
}

/** Lane A: a team key voids the campaign with a reason and the hash of its note. */
export async function teamVoidCampaignIx(
  team: TransactionSigner,
  config: Address,
  campaign: Address,
  args: { reason: number; noteHash: Uint8Array },
  entry?: Address,
): Promise<Instruction> {
  const bytes = encode(S.TEAM_VOID_CAMPAIGN_ARGS, { reason: args.reason, note_hash: args.noteHash });
  const slots = [signer(team), rw(config), rw(campaign), await entryOf(team, campaign, entry), ...eventSlots()];
  return ix(slots, data(P.IX.TEAM_VOID_CAMPAIGN, bytes));
}

/**
 * Lane A, then L14B: a team key opens a contest (`stage` 1) or sends one to the admin (2), the act in its one byte
 * (the second review's S1); raw bytes for the refusals of another byte or length. The config is read only.
 */
export async function teamOpenContestIx(
  team: TransactionSigner,
  config: Address,
  campaign: Address,
  stage: number | Uint8Array,
  entry?: Address,
): Promise<Instruction> {
  const bytes = typeof stage === "number" ? encode(SL.TEAM_OPEN_CONTEST_ARGS, { stage }) : stage;
  const slots = [signer(team), ro(config), rw(campaign), await entryOf(team, campaign, entry), ...eventSlots()];
  return ix(slots, data(P.IX.TEAM_OPEN_CONTEST, bytes));
}

/** Lane C: the snapshot of a reviewed campaign, by any wallet, once the window has closed. */
export function finalizeCampaignIx(campaign: Address, config: Address): Instruction {
  return ix([rw(campaign), rw(config), ...eventSlots()], data(P.IX.FINALIZE_CAMPAIGN));
}

/**
 * Lane C: one entry paid to its stored baker, the Entry closed with its rent back to the baker; since Sprint 27 the fee
 * vault at slot 4 takes the voucher principal of a refunded part.
 */
export function settleEntryIx(
  entry: Address,
  campaign: Address,
  vault: Address,
  baker: Address,
  feeVault: Address = P.FEE_VAULT,
): Instruction {
  const accounts = [rw(entry), rw(campaign), rw(vault), rw(baker), rw(feeVault), ...eventSlots()];
  return ix(accounts, data(P.IX.SETTLE_ENTRY));
}

/** Lane C: the creator's share, once, to the stored creator. */
export function settleCreatorShareIx(campaign: Address, vault: Address, creator: Address): Instruction {
  return ix([rw(campaign), rw(vault), rw(creator), ...eventSlots()], data(P.IX.SETTLE_CREATOR_SHARE));
}

/** Lane D: what Brot keeps moves to the fee vault. */
export function collectFeeIx(campaign: Address, vault: Address, feeVault: Address): Instruction {
  return ix([rw(campaign), rw(vault), rw(feeVault), ...eventSlots()], data(P.IX.COLLECT_FEE));
}

/** Lane C: the prize back to whoever opened, and the opening fee on a house-failure void. */
export function settlePrizeIx(campaign: Address, vault: Address, recipient: Address): Instruction {
  return ix([rw(campaign), rw(vault), rw(recipient), ...eventSlots()], data(P.IX.SETTLE_PRIZE));
}

/** Lane D: the campaign closed; dust and surplus to the fee vault, the rent to the rent payer. */
/** `close_campaign`: `question` is the campaign's stored marker (Sprint 24); unread when the campaign stores none. */
export function closeCampaignIx(
  campaign: Address,
  vault: Address,
  rentPayer: Address,
  feeVault: Address,
  question: Address = campaign,
): Instruction {
  const accounts = [rw(campaign), rw(vault), rw(question), rw(rentPayer), rw(feeVault), ...eventSlots()];
  return ix(accounts, data(P.IX.CLOSE_CAMPAIGN));
}

/** Lane D: the fee vault's surplus to the fee recipient; the config is read only. */
export function sweepFeesIx(config: Address, feeVault: Address, feeRecipient: Address): Instruction {
  return ix([ro(config), rw(feeVault), rw(feeRecipient), ...eventSlots()], data(P.IX.SWEEP_FEES));
}

/**
 * Lane G (amendment 2026-10-09): reads and closes a baker's Join accounts, in index order, after the five
 * listed slots. At least one join per call.
 */
export function tallyLateJoinsIx(baker: Address, campaign: Address, entry: Address, joins: Address[]): Instruction {
  return ix(
    [rw(campaign), rw(entry), rw(baker), ...eventSlots(), ...joins.map((j) => rw(j))],
    data(P.IX.TALLY_LATE_JOINS),
  );
}

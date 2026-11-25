/**
 * Purpose: a pot's review and contest (QUESTION-FORMATS-SPEC 1.0.5 sections 5.1 and 7.8: one review and one contest
 *          for the whole question), built by the Codama client from the Shank IDL: `team_pot_confirm` (63),
 *          `team_pot_void` (64), `team_pot_open_contest` (65), `pot_reread` (66, stage 1: a page of the Cake's records
 *          per call, from the pot's cursor) and `admin_pot_decide` (67, stage 2: confirm or void, never another
 *          winner). The devnet build's instructions only (read/clusters.ts).
 * Version: 0.1.0
 * Sprint:  49 (lane qw: the pot's builders)
 *
 * A builder checks nothing a program rule decides (A-10): a note hash of 32 bytes, a stage byte of 1 or 2, a decision
 * stated by the caller. A team key that opened a house pot may not act on it (`TeamActOnOwnCampaign`): the program
 * decides.
 */
import { AccountRole, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getAdminPotDecideInstruction,
  getPotRereadInstruction,
  getTeamPotConfirmInstruction,
  getTeamPotOpenContestInstruction,
  getTeamPotVoidInstruction,
} from "../../idl/generated/instructions";
import { ContestDecision, ContestStage, VoidReason } from "../../read/constants";
import { configAddress } from "../../read/pdas";
import { potCakeAddress } from "../../read/pdas-questions";
import { withAccounts } from "./token-tail";

const noteOf = (noteHash: Uint8Array) => {
  if (noteHash.length !== 32) throw new RangeError("noteHash must be 32 bytes");
  return noteHash;
};

/** `team_pot_confirm`: ends the pot's review window now. */
export async function buildTeamPotConfirm(a: { teamMember: TransactionSigner; pot: Address }): Promise<Instruction> {
  return getTeamPotConfirmInstruction({ teamMember: a.teamMember, config: await configAddress(), pot: a.pot });
}

/** `team_pot_void(reason, note_hash)`: voids the whole question inside the review window; never inverts. */
export async function buildTeamPotVoid(a: {
  teamMember: TransactionSigner;
  pot: Address;
  reason: VoidReason;
  noteHash: Uint8Array;
}): Promise<Instruction> {
  return getTeamPotVoidInstruction({
    teamMember: a.teamMember,
    config: await configAddress(),
    pot: a.pot,
    reason: a.reason,
    noteHash: noteOf(a.noteHash),
  });
}

/**
 * `team_pot_open_contest(stage)`, the act in its signed byte, stated by the caller and never defaulted:
 * `ContestStage.Stage1` opens the contest (24 hours, `pot_reread`), `ContestStage.Stage2` sends a contest at stage 1
 * to the admin (48 hours).
 */
export async function buildTeamPotOpenContest(a: {
  teamMember: TransactionSigner;
  pot: Address;
  stage: ContestStage.Stage1 | ContestStage.Stage2;
}): Promise<Instruction> {
  if (a.stage !== ContestStage.Stage1 && a.stage !== ContestStage.Stage2)
    throw new RangeError("stage must be ContestStage.Stage1 (open) or ContestStage.Stage2 (send to the admin)");
  return getTeamPotOpenContestInstruction({
    teamMember: a.teamMember,
    config: await configAddress(),
    pot: a.pot,
    stage: a.stage,
  });
}

/**
 * `pot_reread`: anyone, top level only, re-proves the next page of the Cake's records that carry their own time, from
 * the pot's cursor; `proofs` follow the listed slots, read-only, one per record of the page, in record order.
 */
export async function buildPotReread(a: { pot: Address; proofs?: readonly Address[] }): Promise<Instruction> {
  const ix = getPotRereadInstruction({ pot: a.pot, config: await configAddress(), cake: await potCakeAddress(a.pot) });
  return withAccounts(
    ix,
    (a.proofs ?? []).map((address) => ({ address, role: AccountRole.READONLY })),
  );
}

/** `admin_pot_decide`: the admin confirms the stored result (no void reason) or voids the whole question. */
export async function buildAdminPotDecide(a: {
  admin: TransactionSigner;
  pot: Address;
  decision: ContestDecision;
  /** `VoidReason.None` with a confirmation; a reason of the team's class with a void. */
  voidReason: VoidReason;
  noteHash: Uint8Array;
}): Promise<Instruction> {
  return getAdminPotDecideInstruction({
    admin: a.admin,
    config: await configAddress(),
    pot: a.pot,
    decision: a.decision,
    voidReason: a.voidReason,
    noteHash: noteOf(a.noteHash),
  });
}

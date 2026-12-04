/**
 * Purpose: the admin and team-configuration instructions, built by the Codama client from the Shank
 *          IDL with every program address derived here: initialisation, the team keys, the creation
 *          parameters, the fee recipient, the two-step admin change, the pause and its end; the USDC mint (V1).
 * Version: 0.3.1 (Sprint 36's fix round: the fee recipient's account in instructions 0 and 3; 0.3.0, Sprint 29:
 *          `admin_set_usdc`; 0.2.0, Sprint 23: the initialization carries the v2 sections; the
 *          section setters are in ./sections.ts)
 * Sprint:  05 (SDK); T9: the Codama client is the SDK's builder layer; 23; 29
 *
 * Who may sign each one is the program's rule (TP 3.4.3, 3.4.9); a builder only fills the slots in
 * the order of programs/brot-markets/src/instructions/interface.rs.
 */
import { address, type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import {
  getAdminAcceptAdminInstruction,
  getAdminInitializeConfigInstruction,
  getAdminResumeEntriesInstruction,
  getAdminSetCreationParamsInstruction,
  getAdminSetFeeRecipientInstruction,
  getAdminSetTeamInstruction,
  getAdminSetUsdcInstruction,
  getAdminTransferAdminInstruction,
  getTeamPauseEntriesInstruction,
} from "../../idl/generated/instructions";
import type {
  CreationParamsArgs,
  LimitParamsArgs,
  ScheduleParamsArgs,
  SwitchesArgs,
  TierTableArgs,
} from "../../idl/generated/types";
import type { Cluster } from "../../read/clusters";
import { SPL_TOKEN_PROGRAM_ID } from "../../read/constants";
import { configAddress, feeVaultAddress, feeVaultTokenAddress, programDataAddress } from "../../read/pdas";
import { withLedgerRules } from "./ledger";

export type { CreationParamsArgs } from "../../idl/generated/types";

/** The all-zero address, which fills the unused team slots (`GlobalConfig.team` past `team_len`). */
export const ZERO_ADDRESS = address("11111111111111111111111111111111");
/** Most team keys the config holds, one per person (Q12). */
export const MAX_TEAM = 5;

/**
 * `admin_initialize_config`: signed by the program's upgrade authority, in the deploy's session, with every v2
 * section that has a default of its own (Sprint 23); the roles and the kind parameters start at zero.
 */
export async function buildInitializeConfig(a: {
  authority: TransactionSigner;
  admin: Address;
  feeRecipient: Address;
  params: CreationParamsArgs;
  tiers: TierTableArgs;
  schedule: ScheduleParamsArgs;
  limits: LimitParamsArgs;
  switches: SwitchesArgs;
}): Promise<Instruction> {
  return getAdminInitializeConfigInstruction({
    authority: a.authority,
    config: await configAddress(),
    feeVault: await feeVaultAddress(),
    programData: await programDataAddress(),
    admin: a.admin,
    feeRecipient: a.feeRecipient,
    // Sprint 36's fix round: the recipient's own account, which the program requires the System Program's.
    recipient: a.feeRecipient,
    params: a.params,
    tiers: a.tiers,
    schedule: a.schedule,
    limits: a.limits,
    switches: a.switches,
  });
}

/** `admin_set_team`: up to five keys, the rest of the slots zero. */
export async function buildSetTeam(a: {
  admin: TransactionSigner;
  team: readonly Address[];
  /**
   * The cluster the instruction is for, REQUIRED since the fix round of Sprint 55 (the fifth account is required in the devnet build): "devnet" appends
   * `LedgerRules`, read-only, so a poster cannot be named a team key (`RoleOverlap`) and the program does not refuse the instruction for the
   * missing account; "mainnet" builds the four accounts the mainnet build takes (it has no ledger).
   */
  cluster: Cluster;
}): Promise<Instruction> {
  if (a.team.length > MAX_TEAM) throw new RangeError(`at most ${MAX_TEAM} team keys`);
  const team = [...a.team, ...Array<Address>(MAX_TEAM - a.team.length).fill(ZERO_ADDRESS)];
  const ix = getAdminSetTeamInstruction({
    admin: a.admin,
    config: await configAddress(),
    teamLen: a.team.length,
    team,
  });
  return withLedgerRules(ix, a.cluster);
}

/**
 * `admin_set_creation_params`: future campaigns only; raises `params_version` by one, unless `entryPriceMaxAge`
 * is the only field that changes, which no opening signs (V5-PROGRAM-SPEC section 3.2). A call that changes
 * nothing still raises it, as in v1.
 */
export async function buildSetCreationParams(a: {
  admin: TransactionSigner;
  params: CreationParamsArgs;
}): Promise<Instruction> {
  return getAdminSetCreationParamsInstruction({
    admin: a.admin,
    config: await configAddress(),
    creationParams: a.params,
  });
}

/** `admin_set_fee_recipient`: where `sweep_fees` sends the fee vault. */
export async function buildSetFeeRecipient(a: { admin: TransactionSigner; feeRecipient: Address }) {
  return getAdminSetFeeRecipientInstruction({
    admin: a.admin,
    config: await configAddress(),
    feeRecipient: a.feeRecipient,
    recipient: a.feeRecipient,
  });
}

/** `admin_transfer_admin`: names the pending admin; the zero address cancels. */
export async function buildTransferAdmin(a: {
  admin: TransactionSigner;
  newAdmin: Address;
  /** Required, as `buildSetTeam`'s. */
  cluster: Cluster;
}): Promise<Instruction> {
  const ix = getAdminTransferAdminInstruction({
    admin: a.admin,
    config: await configAddress(),
    newAdmin: a.newAdmin,
  });
  return withLedgerRules(ix, a.cluster);
}

/** `admin_accept_admin`: the pending admin accepts. */
export async function buildAcceptAdmin(a: {
  newAdmin: TransactionSigner;
  /** Required, as `buildSetTeam`'s. */
  cluster: Cluster;
}): Promise<Instruction> {
  const ix = getAdminAcceptAdminInstruction({ newAdmin: a.newAdmin, config: await configAddress() });
  return withLedgerRules(ix, a.cluster);
}

/** `team_pause_entries`: a team key stops joins and openings, never payouts. */
export async function buildPauseEntries(a: { teamMember: TransactionSigner }): Promise<Instruction> {
  return getTeamPauseEntriesInstruction({ teamMember: a.teamMember, config: await configAddress() });
}

/** `admin_resume_entries`: the admin ends the pause. */
export async function buildResumeEntries(a: { admin: TransactionSigner }): Promise<Instruction> {
  return getAdminResumeEntriesInstruction({ admin: a.admin, config: await configAddress() });
}

/**
 * `admin_set_usdc` (Sprint 29, V1): the admin sets or (Sprint 29b) changes the USDC mint and creates the fee vault's
 * token account for it, `["fee_vault_token", mint]`, paying its rent, unless it exists. A classic SPL Token mint of six
 * decimals; on mainnet, the multisig's act.
 */
export async function buildSetUsdc(a: { admin: TransactionSigner; mint: Address }): Promise<Instruction> {
  return getAdminSetUsdcInstruction({
    admin: a.admin,
    config: await configAddress(),
    usdcMint: a.mint,
    feeVault: await feeVaultAddress(),
    feeVaultToken: await feeVaultTokenAddress(a.mint),
    tokenProgram: SPL_TOKEN_PROGRAM_ID,
  });
}

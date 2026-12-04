/**
 * Purpose: the six v2 config section setters (instructions 27 to 32), built by the Codama client from the Shank
 *          IDL: the tiers, the schedule, the limits, the roles, the switches and the kind parameters, each signed
 *          by the admin over the whole section.
 * Version: 0.0.2 (Sprint 30: the limits' setter takes the Fornada's limits too)
 * Sprint:  23 (v5 foundations); 30
 *
 * Each replaces its section; the program checks the section's code bounds (V5-PROGRAM-SPEC section 3.2) and raises
 * `params_version` for the tiers and the schedule only. A builder only fills the slots in the order of
 * programs/brot-markets/src/instructions/interface.rs.
 */
import type { Instruction, TransactionSigner } from "@solana/kit";

import {
  getAdminSetKindParamsInstruction,
  getAdminSetLimitsInstruction,
  getAdminSetRolesInstruction,
  getAdminSetScheduleInstruction,
  getAdminSetSwitchesInstruction,
  getAdminSetTiersInstruction,
} from "../../idl/generated/instructions";
import type {
  FornadaLimitsArgs,
  KindParamsArgs,
  LimitParamsArgs,
  RoleKeysArgs,
  ScheduleParamsArgs,
  SwitchesArgs,
  TierTableArgs,
} from "../../idl/generated/types";
import type { Cluster } from "../../read/clusters";
import { configAddress } from "../../read/pdas";
import { withLedgerRules } from "./ledger";

export type {
  FornadaLimitsArgs,
  KindParamsArgs,
  LimitParamsArgs,
  RoleKeysArgs,
  ScheduleParamsArgs,
  SwitchesArgs,
  TierParamsArgs,
  TierTableArgs,
} from "../../idl/generated/types";

/** `admin_set_tiers`: the whole tier table; raises `params_version`. */
export async function buildSetTiers(a: { admin: TransactionSigner; tiers: TierTableArgs }): Promise<Instruction> {
  return getAdminSetTiersInstruction({ admin: a.admin, config: await configAddress(), tierTable: a.tiers });
}

/** `admin_set_schedule`: the whole schedule section; raises `params_version`. */
export async function buildSetSchedule(a: {
  admin: TransactionSigner;
  schedule: ScheduleParamsArgs;
}): Promise<Instruction> {
  return getAdminSetScheduleInstruction({ admin: a.admin, config: await configAddress(), scheduleParams: a.schedule });
}

/**
 * `admin_set_limits`: sponsorship, seeders, the Turbo, vouchers and house campaigns, and (Sprint 30) the Fornada's
 * stake bounds and rollover cap, both parts of the one section, both required: a setter that left the Fornada's out
 * would reset them.
 */
export async function buildSetLimits(a: {
  admin: TransactionSigner;
  limits: LimitParamsArgs;
  fornada: FornadaLimitsArgs;
}): Promise<Instruction> {
  return getAdminSetLimitsInstruction({
    admin: a.admin,
    config: await configAddress(),
    limits: a.limits,
    fornada: a.fornada,
  });
}

/** `admin_set_roles`: the credits authority, the house opener and the voucher authority; zero for none. */
export async function buildSetRoles(a: {
  admin: TransactionSigner;
  roles: RoleKeysArgs;
  /** Required, as `buildSetTeam`'s: "devnet" appends `LedgerRules`, read-only (a poster cannot be named a role key, `RoleOverlap`); "mainnet" builds the four. */
  cluster: Cluster;
}): Promise<Instruction> {
  const ix = getAdminSetRolesInstruction({ admin: a.admin, config: await configAddress(), roleKeys: a.roles });
  return withLedgerRules(ix, a.cluster);
}

/** `admin_set_switches`: the kinds (one bit per `ReaderKind`) and the features switched on. */
export async function buildSetSwitches(a: { admin: TransactionSigner; switches: SwitchesArgs }): Promise<Instruction> {
  return getAdminSetSwitchesInstruction({ admin: a.admin, config: await configAddress(), switches: a.switches });
}

/** `admin_set_kind_params`: the eight per-kind slots, 0 off. */
export async function buildSetKindParams(a: {
  admin: TransactionSigner;
  kindParams: KindParamsArgs;
}): Promise<Instruction> {
  return getAdminSetKindParamsInstruction({ admin: a.admin, config: await configAddress(), kindParams: a.kindParams });
}

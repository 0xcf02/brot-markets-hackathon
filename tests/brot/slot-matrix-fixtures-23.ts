/**
 * Purpose: the slot matrix's baselines for the six v2 section setters of Sprint 23 (instructions 27 to 32), spread
 *          into slot-matrix-fixtures.ts's table: each the admin replacing its section with Sprint 23's defaults (the
 *          roles and the kind parameters with values of their own), in a world of its own.
 * Version: 0.0.1
 * Sprint:  23 (v5 foundations)
 */
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SCHEDULE, DEFAULT_SWITCHES, DEFAULT_TIERS } from "./config-defaults";
import { initConfig } from "./flows";
import * as I from "./instructions";
import { createWorld, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };

/** A world with Sprint 23's config and its admin. */
async function configWorld() {
  const w = await createWorld();
  const { admin } = await initConfig(w);
  return { w, admin };
}

export const BASELINES_23: Record<string, () => Promise<Baseline>> = {
  AdminSetTiers: async () => {
    const { w, admin } = await configWorld();
    return { w, ix: await I.setTiersIx(admin, DEFAULT_TIERS) };
  },
  AdminSetSchedule: async () => {
    const { w, admin } = await configWorld();
    return { w, ix: await I.setScheduleIx(admin, DEFAULT_SCHEDULE) };
  },
  AdminSetLimits: async () => {
    const { w, admin } = await configWorld();
    return { w, ix: await I.setLimitsIx(admin, DEFAULT_LIMITS) };
  },
  AdminSetRoles: async () => {
    const { w, admin } = await configWorld();
    const [a, b, c] = await Promise.all([1, 2, 3].map(() => generateKeyPairSigner()));
    const roles = { credits_authority: a.address, house_opener: b.address, voucher_authority: c.address };
    return { w, ix: await I.setRolesIx(admin, roles) };
  },
  AdminSetSwitches: async () => {
    const { w, admin } = await configWorld();
    return { w, ix: await I.setSwitchesIx(admin, DEFAULT_SWITCHES) };
  },
  AdminSetKindParams: async () => {
    const { w, admin } = await configWorld();
    // Sprint 43: slot 0 is the pool-price kind's floor, at least US$1,000; slot 7 is read by no reader.
    return { w, ix: await I.setKindParamsIx(admin, { slots: [1_000n, 0n, 0n, 0n, 0n, 0n, 0n, 2n] }) };
  },
};

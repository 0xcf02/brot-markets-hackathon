/**
 * Purpose: the slot matrix's baselines for Sprint 25's four instructions, spread into slot-matrix-fixtures.ts's table
 *          through slot-matrix-fixtures-v5.ts: a KOL's first grant by the credits authority; the close of a zeroed
 *          record by the authority, its rent to the admin who granted it first; a KOL's credit opening of the default
 *          question; and the house opener's opening of it. Each in a world of its own (./free-openings.ts), each
 *          accepted by the program before its cases run.
 * Version: 0.1.0
 * Sprint:  25 (house campaigns and Levain credits)
 */
import type { Instruction } from "@solana/kit";

import { grant, LEVAIN_EXPIRES, rolesWorld } from "./free-openings";
import * as I25 from "./instructions-25";
import { openArgs } from "./opening";
import * as P from "./program";
import { expectOk, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_25: Record<string, () => Promise<Baseline>> = {
  CreditsSet: async () => {
    const w = await rolesWorld();
    const first = { creator: w.kol.address, loaf: 5, batch: 0, bakery: 0, level: 1, expiresAt: LEVAIN_EXPIRES };
    return { w, ix: await I25.creditsSetIx(w.authority, { ...first, expectedRevision: 0 }) };
  },
  CreditsClose: async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.admin, w.kol.address, { loaf: 0, batch: 0, bakery: 0 }));
    return { w, ix: await I25.creditsCloseIx(w.authority, w.kol.address, w.admin.address) };
  },
  UserOpenWithCredit: async () => {
    const w = await rolesWorld();
    expectOk(await grant(w, w.authority, w.kol.address));
    return { w, ix: await I25.openWithCreditIx(w.kol, openArgs(w, { tier: P.Tier.Loaf })) };
  },
  HouseOpenCampaign: async () => {
    const w = await rolesWorld();
    return { w, ix: await I25.houseOpenIx(w.opener, openArgs(w)) };
  },
};

/**
 * Purpose: the slot matrix's baselines for Sprint 26's two instructions, spread into slot-matrix-fixtures.ts's table
 *          through slot-matrix-fixtures-v5.ts: a third party's US$500 prize on a paid campaign; and its settlement once
 *          the campaign, with no entry, resolved NO and was finalized. Each in a world of its own (./prizes.ts), each
 *          accepted by the program before its cases run.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes)
 */
import type { Instruction } from "@solana/kit";

import { resolveNo } from "./free-openings";
import * as I26 from "./instructions-26";
import { addPrize, prizeCost, prizeWorld } from "./prizes";
import { expectOk, type World } from "./setup";
import { opened, tallyAndFinalize } from "./vouchers";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_26: Record<string, () => Promise<Baseline>> = {
  SponsorAddPrize: async () => {
    const w = await prizeWorld();
    const { campaign } = await opened(w);
    return { w, ix: await I26.sponsorAddPrizeIx(w.sponsor, campaign, { usd: 500n, maxLamports: prizeCost(w, 500n) }) };
  },
  SettleSponsorPrize: async () => {
    const w = await prizeWorld();
    const { campaign } = await opened(w);
    expectOk(await addPrize(w, w.sponsor, campaign, 500n));
    await resolveNo(w, campaign);
    await tallyAndFinalize(w, campaign, []);
    return { w, ix: await I26.settleSponsorPrizeIx(campaign, w.sponsor.address) };
  },
};

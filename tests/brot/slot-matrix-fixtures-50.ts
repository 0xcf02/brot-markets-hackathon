/**
 * Purpose: the slot matrix's baselines for the pot's eight settlement instructions (Sprint 50, QUESTION-FORMATS-SPEC
 *          1.0.5 section 5.1), spread into slot-matrix-fixtures.ts's table: a tally of a confirmed pot's entry, the
 *          snapshot of a tallied pot, an entry's payment, the fee, the creator's share, the opening prize and a sponsor's
 *          prize, and the close of a pot with everything else settled. Each accepted by the program.
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import type { Instruction } from "@solana/kit";

import { readPot } from "./questions-pot-kit";
import { ready } from "./questions-pot-ready";
import {
  collectFeeIx,
  potCloseIx,
  potFinalizeIx,
  potTallyIx,
  prizeIx,
  settleEntryIx,
  shareIx,
  sponsorPrizeIx,
} from "./questions-pot-settle-kit";
import { expectOk, send, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_50: Record<string, () => Promise<Baseline>> = {
  PotTally: async () => {
    const r = await ready(false, "final");
    const e = r.entries[0]!;
    return { w: r.w, ix: await potTallyIx(r.at, e.entry, e.baker, 0, 1) };
  },
  PotFinalize: async () => {
    const r = await ready(false, "tallied");
    return { w: r.w, ix: await potFinalizeIx(r.at) };
  },
  PotSettleEntry: async () => {
    const r = await ready(false, "finalized");
    const e = r.entries[0]!;
    return { w: r.w, ix: await settleEntryIx(r.w, r.at, e.baker, e.answer) };
  },
  PotCollectFee: async () => {
    const r = await ready(false, "entries");
    return { w: r.w, ix: await collectFeeIx(r.w, r.at) };
  },
  PotSettleCreatorShare: async () => {
    const r = await ready(false, "fee");
    return { w: r.w, ix: await shareIx(r.w, r.at, readPot(r.w, r.at.pot).creator) };
  },
  PotSettlePrize: async () => {
    const r = await ready(false, "fee");
    return { w: r.w, ix: await prizeIx(r.w, r.at, readPot(r.w, r.at.pot).creator) };
  },
  PotSettleSponsorPrize: async () => {
    const r = await ready(false, "fee");
    return { w: r.w, ix: await sponsorPrizeIx(r.w, r.at, r.sponsor.address) };
  },
  PotClose: async () => {
    const r = await ready(false, "fee");
    const creator = readPot(r.w, r.at.pot).creator;
    expectOk(await send(r.w, [await shareIx(r.w, r.at, creator)]));
    expectOk(await send(r.w, [await prizeIx(r.w, r.at, creator)]));
    expectOk(await send(r.w, [await sponsorPrizeIx(r.w, r.at, r.sponsor.address)]));
    return { w: r.w, ix: await potCloseIx(r.w, r.at, creator) };
  },
};

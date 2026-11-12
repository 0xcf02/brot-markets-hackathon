/**
 * Purpose: the slot matrix's baselines for the pool-price kind's two instructions (Sprint 43), spread into
 *          slot-matrix-fixtures.ts's table through slot-matrix-fixtures-v5.ts: a window's first track, which creates
 *          it, on a campaign opened on the captured Raydium pool; and a window's close, written at the PDA of a
 *          campaign that no longer exists (closed), its rent to the payer it names. Each accepted by the program.
 * Version: 0.1.0
 * Sprint:  43 (the pool-price kind)
 */
import type { Instruction } from "@solana/kit";

import { POOL, RECORD, openPool, poolWorld, spotOfCaptured, writeWindow } from "./pool-kit";
import { closePoolWindowIx, trackPoolWindowIx } from "./pool-window-kit";
import * as P from "./program";
import { createWorld, expectOk, fundedWallet, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_43: Record<string, () => Promise<Baseline>> = {
  TrackPoolWindow: async () => {
    const w = await poolWorld();
    const { sent, campaign } = await openPool(w, spotOfCaptured() * 2n);
    expectOk(sent);
    return { w, ix: await trackPoolWindowIx(w.creator, campaign, POOL, RECORD) };
  },
  ClosePoolWindow: async () => {
    const w = await createWorld();
    const payer = await fundedWallet(w, 1n);
    const campaign = await P.campaignPda(4_343n);
    await writeWindow(w, campaign, payer.address);
    return { w, ix: await closePoolWindowIx(campaign, payer.address) };
  },
};

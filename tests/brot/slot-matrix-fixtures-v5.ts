/**
 * Purpose: the slot matrix's baselines for the scaffold's stubs (Sprint 23, after gate G0; instructions 33 to 49),
 *          spread into slot-matrix-fixtures.ts's table: each stub with every slot and argument filled (./stubs-v5.ts),
 *          in a world of its own with Sprint 23's config. The program refuses each, the baseline and every case alike,
 *          with `InstructionNotBuilt` (`DISABLED` in scripts/slot-matrix-spec.ts). And the built ones' real baselines:
 *          `creator_cancel_campaign` (Sprint 24), an open campaign with no entry, cancelled by its creator; Sprint 25's
 *          four in ./slot-matrix-fixtures-25.ts, Sprint 26's two in ./slot-matrix-fixtures-26.ts, Sprint 27's in
 *          ./slot-matrix-fixtures-27.ts.
 * Version: 0.0.5 (Sprint 26: the added prizes; 0.0.4, Sprint 27: the seeder and the vouchers; 0.0.3, Sprint 25: the
 *          four built; 0.0.2, Sprint 24)
 * Sprint:  23 (the scaffold after gate G0); 24; 25; 26; 27
 */
import type { Instruction } from "@solana/kit";

import { initConfig } from "./flows";
import { openingWorld, tryOpen } from "./opening";
import * as P from "./program";
import { cancelCampaignIx } from "./question";
import { createWorld, fundedWallet, type World } from "./setup";
import { BASELINES_25 } from "./slot-matrix-fixtures-25";
import { BASELINES_26 } from "./slot-matrix-fixtures-26";
import { BASELINES_27 } from "./slot-matrix-fixtures-27";
import { BASELINES_30 } from "./slot-matrix-fixtures-30";
import { BASELINES_43 } from "./slot-matrix-fixtures-43";
import { STUBS, stubIx } from "./stubs-v5";
import { escrowReleaseIx, writeEscrow } from "./escrow-kit";
import { ataOf, createMint, setTokenAccount, setUsdcIx } from "./usdc-kit";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_V5: Record<string, () => Promise<Baseline>> = {
  ...Object.fromEntries(
    STUBS.map((s): [string, () => Promise<Baseline>] => [
      s.name,
      async () => {
        const w = await createWorld();
        await initConfig(w);
        const who = await fundedWallet(w, 10n);
        return { w, ix: await stubIx(s, who) };
      },
    ]),
  ),
  // Sprint 24: the creator's cancel of its own open campaign with no entry, which the program accepts.
  CreatorCancelCampaign: async () => {
    const w = await openingWorld();
    const { campaign } = await tryOpen(w, w.creator);
    return { w, ix: await cancelCampaignIx(w.creator, campaign) };
  },
  ...BASELINES_25,
  ...BASELINES_26,
  ...BASELINES_27,
  ...BASELINES_30,
  ...BASELINES_43,
  // Sprint 29: the USDC mint set once, a test mint written into LiteSVM (./usdc-kit.ts).
  AdminSetUsdc: async () => {
    const w = await createWorld();
    const { admin } = await initConfig(w);
    return { w, ix: await setUsdcIx(admin, await createMint(w.client)) };
  },
  // Sprint 29b: an escrow holding units, written into LiteSVM, and its recipient's usable ATA.
  EscrowRelease: async () => {
    const w = await createWorld();
    const { admin } = await initConfig(w);
    const mint = await createMint(w.client);
    const source = await P.campaignPda(77n);
    await writeEscrow(w.client, source, admin.address, mint, 9n);
    setTokenAccount(w.client, await ataOf(admin.address, mint), mint, admin.address, 0n);
    return { w, ix: await escrowReleaseIx(source, admin.address, mint) };
  },
};

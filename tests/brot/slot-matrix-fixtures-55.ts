/**
 * Purpose: the slot matrix's baselines for R3's two instructions (Sprint 55, QUESTION-FORMATS-SPEC 1.0.8 sections 4.4 and 8.3), spread into
 *          slot-matrix-fixtures.ts's table: `admin_set_ledger` on a world with no `LedgerRules` yet, and `ledger_post` on a question whose
 *          deadline Clock is recorded, the poster ready to post a total under the line. Each accepted by the program.
 * Version: 0.1.0
 * Sprint:  55 (R3, Brot's count of the ledger)
 */
import { generateKeyPairSigner, type Instruction } from "@solana/kit";

import {
  ask,
  adminSetLedgerIx,
  ledgerPostIx,
  ledgerWorld,
  openLedger,
  postOf,
  recordClock,
} from "./questions-ledger-kit";
import { cakeWorld } from "./questions-cake-kit";
import { expectOk, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };

export const BASELINES_55: Record<string, () => Promise<Baseline>> = {
  AdminSetLedger: async () => {
    const w = await cakeWorld({ public: false });
    const poster = await generateKeyPairSigner();
    return { w, ix: await adminSetLedgerIx(w.admin, poster.address) };
  },
  LedgerPost: async () => {
    const { w, poster } = await ledgerWorld();
    const a = ask(112, w, []);
    const o = await openLedger(w, a);
    expectOk(o.sent);
    expectOk(await recordClock(w, a, o.cake, o.campaign));
    return { w, ix: await ledgerPostIx(poster, o.cake, o.campaign, postOf(w, o.cake, [5n, 0n])) };
  },
};

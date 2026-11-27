/**
 * Purpose: a world brought to each race instruction section 13 budgets for Sprint 51's F8 and Sprint 52's liveness (a touch, a liveness
 *          record, `cake_resolve` of a race with no touch and of one decided by a touch); shared by scripts/measure-cu.ts.
 * Version: 0.1.0
 * Sprint:  52 (part B: a race's liveness)
 */
import type { Instruction } from "@solana/kit";

import { cakeRecordIx, cakeResolveIx, proofsAt } from "./questions-cake-flow";
import { aliveAll, book, clockAt, LIVE, openRaceOf } from "./questions-new-kit";
import { E8, FIXTURE } from "./questions-pot-kit";
import { expectOk, send, type World } from "./setup";

type Make = () => Promise<{ w: World; ix: Instruction }>;

export const RACE_CU: Record<string, Make> = {
  "race cake_record what 5 (one price subject's liveness)": async () => {
    const { w, at, deadline } = await openRaceOf(["BTC", "SOL"]);
    clockAt(w, deadline + 10n);
    const [proof] = await proofsAt(w, deadline, [[FIXTURE.BTC, LIVE.BTC]]);
    return { w, ix: cakeRecordIx(at.cake, at.pot, 5, 0b1, [proof!], 0n) };
  },
  "race cake_record what 3 (a touch)": async () => {
    const { w, at, opens } = await openRaceOf(["BTC", "SOL"]);
    const minute = opens + 600n;
    clockAt(w, minute + 30n);
    const [proof] = await proofsAt(w, minute, [[FIXTURE.SOL, 141n * E8]]);
    return { w, ix: cakeRecordIx(at.cake, at.pot, 3, 0b10, [proof!], minute) };
  },
  "race cake_resolve (four subjects, no touch, every feed alive)": async () => {
    const { w, at, deadline } = await openRaceOf(["WBTC", "BTC", "SOL", "ETH"]);
    await aliveAll(w, at);
    clockAt(w, deadline + 3_600n);
    return { w, ix: cakeResolveIx(at.cake, at.pot) };
  },
  "race cake_resolve (a touch decides)": async () => {
    const { w, at, opens } = await openRaceOf(["BTC", "SOL"]);
    const minute = opens + 600n;
    clockAt(w, minute + 30n);
    const [proof] = await proofsAt(w, minute, [[FIXTURE.SOL, 141n * E8]]);
    expectOk(await send(w, [cakeRecordIx(at.cake, at.pot, 3, 0b10, [proof!], minute)]));
    clockAt(w, book(w, at).closes);
    return { w, ix: cakeResolveIx(at.cake, at.pot) };
  },
};

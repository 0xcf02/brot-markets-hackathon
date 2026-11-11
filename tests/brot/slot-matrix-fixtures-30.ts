/**
 * Purpose: the slot matrix's baselines for the Fornada's five instructions (Sprint 30), spread into
 *          slot-matrix-fixtures.ts's table through slot-matrix-fixtures-v5.ts: a Fornada created over three house
 *          campaigns; a ticket bought; the three legs, final, recorded and settled; a ticket paid; the close. Each in a
 *          world of its own (./fornada-kit.ts), each accepted by the program before its cases run.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import type { Address, Instruction } from "@solana/kit";

import {
  bought,
  closeIx,
  created,
  finalLeg,
  fornadaWorld,
  legPairs,
  openLegs,
  rawBuyIx,
  rawCreateIx,
  readFornada,
  settleIx,
  settleTicketIx,
  type FornadaWorld,
} from "./fornada-kit";
import * as P from "./program";
import { expectOk, send, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };

/** A Fornada over three house campaigns, one ticket of the first baker's, its legs final when `settled` asks. */
async function ready(stage: "open" | "final" | "settled") {
  const w = await fornadaWorld();
  const legs = await openLegs(w, 3);
  const { fornada } = await created(w, legs);
  const stake = readFornada(w, fornada).min_stake as bigint;
  await bought(w, w.bakers[0], fornada, legs, { picks: [P.Side.No, P.Side.No, P.Side.No], stake });
  if (stage !== "open") for (const leg of legs) finalLeg(w, leg, P.Outcome.No);
  if (stage === "settled") expectOk(await send(w, [await settleIx(fornada, legs)]));
  return { w, legs, fornada, stake };
}

async function settledAndPaid(): Promise<{ w: FornadaWorld; fornada: Address }> {
  const { w, fornada } = await ready("settled");
  expectOk(await send(w, [await settleTicketIx(fornada, w.bakers[0].address)]));
  return { w, fornada };
}

export const BASELINES_30: Record<string, () => Promise<Baseline>> = {
  FornadaCreate: async () => {
    const w = await fornadaWorld();
    const legs = await openLegs(w, 3);
    return { w, ix: await rawCreateIx(w.opener, 4_242n, 1n, legPairs(w, legs)) };
  },
  FornadaBuyTicket: async () => {
    const { w, legs, fornada, stake } = await ready("open");
    const picks = Uint8Array.of(0, 1, 0, 0, 0);
    return { w, ix: await rawBuyIx(w.bakers[1], fornada, { index: 0, picks, stake }, legPairs(w, legs)) };
  },
  FornadaSettle: async () => {
    const { w, legs, fornada } = await ready("final");
    return { w, ix: await settleIx(fornada, legs) };
  },
  FornadaSettleTicket: async () => {
    const { w, fornada } = await ready("settled");
    return { w, ix: await settleTicketIx(fornada, w.bakers[0].address) };
  },
  FornadaClose: async () => {
    const { w, fornada } = await settledAndPaid();
    return { w, ix: await closeIx(fornada, w.opener.address) };
  },
};

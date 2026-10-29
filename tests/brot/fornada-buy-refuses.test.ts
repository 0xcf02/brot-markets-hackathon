/**
 * Purpose: `fornada_buy_ticket`'s refusals on the binary (V5-PROGRAM-SPEC 1.0.9 sections 4.3 and 5.15, I10′; Sprint
 *          30), each with its own error, the baker's SOL and the Fornada's books untouched: the FORNADA switch off
 *          (`FeatureDisabled`), the pause (`FornadaWhilePaused`), at the ticket close (`FornadaTicketsClosed`), the legs
 *          missing, swapped or another campaign's (`FornadaLegsMismatch`), another metric account
 *          (`MetricAccountMismatch`), a leg no longer open (`CampaignNotOpen`), a pick of 2 or past the legs
 *          (`FornadaPicksInvalid`), a stake a lamport outside the bounds (`FornadaStakeOutOfRange`), an index used
 *          (`AlreadyInitialized`), a settled Fornada (`FornadaNotOpen`). The bounds themselves pass. Runs after the
 *          SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { buildFornadaBuyTicket } from "@brot/sdk/tx";

import {
  created,
  finalLeg,
  fornadaSwitchIx,
  fornadaWorld,
  legPairs,
  openLegs,
  readFornada,
  settleIx,
  tryBuy,
  type FornadaWorld,
} from "./fornada-kit";
import * as I from "./instructions";
import * as P from "./program";
import { balance, expectError, expectOk, send, setTime } from "./setup";

const [YES, NO] = [P.Side.Yes, P.Side.No];
const t = (stake: bigint, picks: number[] = [NO, YES, NO], index = 0) => ({ index, picks, stake });

async function world() {
  const w = await fornadaWorld();
  const legs = await openLegs(w, 3);
  const { fornada } = await created(w, legs);
  return { w, legs, fornada, min: readFornada(w, fornada).min_stake as bigint };
}

/** Expects `name` from a buy, the baker's balance and the Fornada's stakes unchanged. */
async function refused(w: FornadaWorld, fornada: Address, sent: Promise<{ sent: any }>, name: any) {
  const baker = w.bakers[0];
  const before = [balance(w, baker.address), readFornada(w, fornada).stakes_total];
  expectError((await sent).sent, name);
  expect([balance(w, baker.address), readFornada(w, fornada).stakes_total]).toEqual(before);
}

describe("fornada_buy_ticket refuses", () => {
  test("the switch off, the pause, the ticket close", async () => {
    const { w, legs, fornada, min } = await world();
    const baker = w.bakers[0];
    expectOk(await send(w, [await fornadaSwitchIx(w.admin, false)]));
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min)), "FeatureDisabled");
    expectOk(await send(w, [await fornadaSwitchIx(w.admin, true)]));
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min)), "FornadaWhilePaused");
    expectOk(await send(w, [await I.resumeEntriesIx(w.admin)]));
    expectOk((await tryBuy(w, baker, fornada, legs, t(min))).sent);
    setTime(w.client, readFornada(w, fornada).ticket_close_at as bigint);
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min, [NO, NO, NO], 1)), "FornadaTicketsClosed");
  });

  test("the legs missing, swapped or another's; another metric account; a leg no longer open", async () => {
    const { w, legs, fornada, min } = await world();
    const baker = w.bakers[0];
    await refused(w, fornada, tryBuy(w, baker, fornada, legs.slice(0, 2), t(min)), "FornadaLegsMismatch");
    const swapped = [legs[1], legs[0], legs[2]];
    await refused(w, fornada, tryBuy(w, baker, fornada, swapped, t(min)), "FornadaLegsMismatch");
    const [other] = await openLegs(w, 1);
    await refused(w, fornada, tryBuy(w, baker, fornada, [legs[0], legs[1], other], t(min)), "FornadaLegsMismatch");
    const pairs = legPairs(w, legs).map((leg, i) => (i === 2 ? { ...leg, metricAccount: P.SOL_USD_ACCOUNT } : leg));
    const wrongMetric = async () => {
      const picks = [NO, YES, NO];
      const ix = await buildFornadaBuyTicket({ baker, fornada, index: 0, picks, stake: min, legs: pairs });
      return { sent: await send(w, [ix]) };
    };
    await refused(w, fornada, wrongMetric(), "MetricAccountMismatch");
    finalLeg(w, legs[1], P.Outcome.Yes, P.Status.InReview);
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min)), "CampaignNotOpen");
  });

  test("the picks, the stake's bounds, an index used, a settled Fornada", async () => {
    const { w, legs, fornada, min } = await world();
    const baker = w.bakers[0];
    const max = readFornada(w, fornada).max_stake as bigint;
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min, [NO, 2, NO])), "FornadaPicksInvalid");
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min, [NO, NO, NO, NO])), "FornadaPicksInvalid");
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min - 1n)), "FornadaStakeOutOfRange");
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(max + 1n)), "FornadaStakeOutOfRange");
    expectOk((await tryBuy(w, baker, fornada, legs, t(min))).sent);
    expectOk((await tryBuy(w, baker, fornada, legs, t(max, [YES, YES, YES], 1))).sent);
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min, [NO, NO, NO], 1)), "AlreadyInitialized");
    expect(readFornada(w, fornada)).toMatchObject({ stakes_total: min + max, tickets: 2 });
    for (const leg of legs) finalLeg(w, leg, P.Outcome.No);
    expectOk(await send(w, [await settleIx(fornada, legs)]));
    await refused(w, fornada, tryBuy(w, baker, fornada, legs, t(min, [NO, NO, NO], 2)), "FornadaNotOpen");
  });
});

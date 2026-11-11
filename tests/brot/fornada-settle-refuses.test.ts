/**
 * Purpose: the refusals after the tickets on the binary (V5-PROGRAM-SPEC 1.0.9 sections 4.3 and 5.15; Sprint 30): the
 *          settlement with no leg, a leg not final, another campaign, a leg twice or already recorded
 *          (`FornadaLegsMismatch`, `FornadaLegNotFinal`), a settled Fornada (`FornadaNotOpen`); a leg recorded alone
 *          (`FornadaLegsRecorded`) released at once; a leg's close held until its Fornada records it
 *          (`FornadaLegHeld`); a ticket's payout before the settlement (`FornadaNotSettled`), to another baker or of
 *          another Fornada (`FornadaTicketMismatch`), twice (`AlreadySettled`); the close before the settlement, with a
 *          ticket open, to another rent payer (`FornadaNotSettled`, `FornadaTicketsOpen`, `RentPayerNotStored`). The
 *          pause stops none of them (I10′). Runs after the SBF build.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import { describe, expect, test } from "bun:test";
import type { Address } from "@solana/kit";

import { buildCloseCampaign } from "@brot/sdk/tx";

import { readCampaign } from "./flows";
import {
  bought,
  closeIx,
  created,
  finalLeg,
  fornadaWorld,
  openLegs,
  readFornada,
  settleIx,
  settleTicketIx,
  type FornadaWorld,
} from "./fornada-kit";
import * as I from "./instructions";
import { decode, encode } from "./layouts";
import * as P from "./program";
import { accountData, expectError, expectOk, send } from "./setup";
import { CAMPAIGN } from "./structs";

const NO = P.Side.No;

async function world() {
  const w = await fornadaWorld();
  const legs = await openLegs(w, 3);
  const { fornada } = await created(w, legs);
  const stake = readFornada(w, fornada).min_stake as bigint;
  await bought(w, w.bakers[0], fornada, legs, { picks: [NO, NO, NO], stake });
  return { w, legs, fornada };
}

/** Writes what a no-entry campaign's settlement leaves: every flag set, so only its Fornadas can hold its close. */
function settledLeg(w: FornadaWorld, leg: Address) {
  const account = w.client.svm.getAccount(leg);
  if (!account.exists) throw new Error("no leg");
  const values = decode(CAMPAIGN, accountData(w, leg));
  const flags = { fee_collected: true, prize_settled: true, creator_share_settled: true, settle_mode: 3 };
  const data = encode(CAMPAIGN, { ...values, ...flags, status: P.Status.Settled, outcome: P.Outcome.No });
  w.client.svm.setAccount({ ...account, address: leg, data });
}

describe("fornada_settle refuses, and holds the legs", () => {
  test("no leg, a leg not final, another campaign, a leg twice, then a leg recorded alone and released", async () => {
    const { w, legs, fornada } = await world();
    const [other] = await openLegs(w, 1);
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectError(await send(w, [await settleIx(fornada, [])]), "FornadaLegsMismatch");
    expectError(await send(w, [await settleIx(fornada, [legs[0]])]), "FornadaLegNotFinal");
    finalLeg(w, legs[0], P.Outcome.Yes);
    expectError(await send(w, [await settleIx(fornada, [legs[0], legs[0]])]), "FornadaLegsMismatch");
    const recorded = expectOk(await send(w, [await settleIx(fornada, [legs[0]])]));
    expect(recorded.events[0]).toMatchObject({
      name: "FornadaLegsRecorded",
      data: { fornada, legs_recorded: 1, legs_void: 0, legs_yes: 1 },
    });
    expect([readCampaign(w, legs[0]).fornada_refs, readCampaign(w, legs[1]).fornada_refs]).toEqual([0, 1]);
    expectError(await send(w, [await settleIx(fornada, [legs[0]])]), "FornadaLegsMismatch");
    finalLeg(w, other, P.Outcome.No);
    expectError(await send(w, [await settleIx(fornada, [other])]), "FornadaLegsMismatch");
    for (const leg of legs.slice(1)) finalLeg(w, leg, P.Outcome.Void);
    expectOk(await send(w, [await settleIx(fornada, legs.slice(1))]));
    expect(readFornada(w, fornada)).toMatchObject({ status: 1, legs_recorded: 7, legs_void: 6, legs_yes: 1 });
    expectError(await send(w, [await settleIx(fornada, [legs[0]])]), "FornadaNotOpen");
  });

  test("a leg's close waits for its Fornada to record it, and only for that", async () => {
    const { w, legs, fornada } = await world();
    settledLeg(w, legs[0]);
    const question = readCampaign(w, legs[0]).question as Address;
    const close = await buildCloseCampaign({ campaign: legs[0], rentPayer: w.opener.address, question });
    expectError(await send(w, [close]), "FornadaLegHeld");
    expectOk(await send(w, [await settleIx(fornada, [legs[0]])]));
    expectOk(await send(w, [close]));
  });
});

describe("fornada_settle_ticket and fornada_close refuse", () => {
  test("a payout before the settlement, to another baker, of another Fornada, twice; under the pause", async () => {
    const { w, legs, fornada } = await world();
    const [ana, bia] = w.bakers;
    expectError(await send(w, [await settleTicketIx(fornada, ana.address)]), "FornadaNotSettled");
    expectError(await send(w, [await closeIx(fornada, w.opener.address)]), "FornadaNotSettled");
    for (const leg of legs) finalLeg(w, leg, P.Outcome.No);
    expectOk(await send(w, [await I.pauseEntriesIx(w.team)]));
    expectOk(await send(w, [await settleIx(fornada, legs)]));
    const toBia = I.withSlot(await settleTicketIx(fornada, ana.address), 3, { address: bia.address });
    expectError(await send(w, [toBia]), "FornadaTicketMismatch");
    const another = await P.fornadaPda(123_456n);
    const elsewhere = I.withSlot(await settleTicketIx(fornada, ana.address), 1, { address: another });
    expectError(await send(w, [elsewhere]), "FornadaTicketMismatch");
    expectError(await send(w, [await closeIx(fornada, w.opener.address)]), "FornadaTicketsOpen");
    expectOk(await send(w, [await settleTicketIx(fornada, ana.address)]));
    expectError(await send(w, [await settleTicketIx(fornada, ana.address)]), "AlreadySettled");
    expectError(await send(w, [await closeIx(fornada, ana.address)]), "RentPayerNotStored");
    expectOk(await send(w, [await closeIx(fornada, w.opener.address)]));
    expectError(await send(w, [await closeIx(fornada, w.opener.address)]), "AlreadyClosed");
  });
});

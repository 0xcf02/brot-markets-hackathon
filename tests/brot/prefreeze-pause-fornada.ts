/**
 * Purpose: the Fornada's part of the pause walk (./prefreeze-pause.test.ts; V5-PROGRAM-SPEC 1.0.9 I10′, Sprint 30):
 *          before the pause, a Fornada over three house campaigns with one ticket; under it, a new Fornada and a new
 *          ticket are refused (`FornadaWhilePaused`), and the settlement, the ticket's payout and the close all run.
 * Version: 0.1.0
 * Sprint:  30 (the Fornada)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import {
  bought,
  closeIx,
  finalLeg,
  fornadaSwitchIx,
  openLegs,
  readFornada,
  settleIx,
  settleTicketIx,
  tryBuy,
  tryCreate,
  type FornadaWorld,
} from "./fornada-kit";
import * as P from "./program";
import { expectOk, send, type Sent, type World } from "./setup";

type Ready = { legs: Address[]; fornada: Address; opener: KeyPairSigner; baker: KeyPairSigner };

/** Before the pause: the switch on, three house campaigns opened by `opener` (a team key), a Fornada, one ticket. */
export async function fornadaBeforePause(
  w: World,
  admin: KeyPairSigner,
  opener: KeyPairSigner,
  baker: KeyPairSigner,
): Promise<Ready> {
  expectOk(await send(w, [await fornadaSwitchIx(admin)]));
  const legs = await openLegs({ ...w, opener } as FornadaWorld, 3);
  const made = await tryCreate(w, opener, legs);
  expectOk(made.sent);
  const stake = readFornada(w, made.fornada).min_stake as bigint;
  await bought(w, baker, made.fornada, legs, { picks: [P.Side.No, P.Side.No, P.Side.No], stake });
  return { legs, fornada: made.fornada, opener, baker };
}

/** Under the pause: the two new uses refused, the rest run; `keep` records each outcome by name. */
export async function fornadaUnderPause(
  w: World,
  admin: KeyPairSigner,
  r: Ready,
  keep: (name: string, sent: Sent) => Sent,
) {
  // A setter of the walk may have switched the Fornada off again: the pause, not the switch, is what this shows.
  expectOk(await send(w, [await fornadaSwitchIx(admin)]));
  keep("FornadaCreate", (await tryCreate(w, r.opener, r.legs)).sent);
  const stake = readFornada(w, r.fornada).min_stake as bigint;
  keep("FornadaBuyTicket", (await tryBuy(w, r.baker, r.fornada, r.legs, { index: 1, picks: [1, 1, 1], stake })).sent);
  for (const leg of r.legs) finalLeg(w, leg, P.Outcome.No);
  keep("FornadaSettle", await send(w, [await settleIx(r.fornada, r.legs)]));
  keep("FornadaSettleTicket", await send(w, [await settleTicketIx(r.fornada, r.baker.address)]));
  keep("FornadaClose", await send(w, [await closeIx(r.fornada, r.opener.address)]));
}

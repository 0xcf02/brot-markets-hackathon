/**
 * Purpose: the slot matrix's baselines for the pot's eleven instructions (Sprint 49, QUESTION-FORMATS-SPEC 1.0.5
 *          section 5.1), spread into slot-matrix-fixtures.ts's table: a partner's credit opening and the house's, a
 *          join and a voucher's join on an answer, a prize, the review's confirm and void, the contest's opening, a
 *          stage 1 page and the admin's stage 2 decision on resolved pots, and the creator's cancel of a pot with no
 *          entry. Each accepted by the program.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review)
 */
import type { Address, Instruction } from "@solana/kit";

import * as P from "./program";
import { cakeResolveIx } from "./questions-cake-flow";
import {
  joinPot,
  potAddPrizeIx,
  potCancelIx,
  potConfirmIx,
  potContestIx,
  potDecideIx,
  potJoinIx,
  potRereadIx,
  potVoidIx,
  potVoucherJoinIx,
  recordAll,
  resolvePot,
} from "./questions-pot-flow";
import { ask, E8, openPot, potOpenIx, potWorld, readPot } from "./questions-pot-kit";
import { expectOk, fundedWallet, now, send, setTime, type World } from "./setup";
import { load } from "./vouchers";

type Baseline = { w: World; ix: Instruction };
const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
const TO = [63_000n * E8, 110n * E8, 2_940n * E8];

/** An open pot with a stored opening, and a baker with no entry. */
async function opened() {
  const w = await potWorld();
  const o = await openPot(w, ask(w));
  expectOk(o.sent);
  return { w, o, baker: await fundedWallet(w) };
}

/** A pot resolved with SOL the winner, in its review window. */
async function inReview() {
  const { w, o, baker } = await opened();
  expectOk(await joinPot(w, baker, o, 1, P.SOL));
  const proofs = await resolvePot(w, o, FROM, TO);
  return { w, o, proofs };
}

export const BASELINES_49: Record<string, () => Promise<Baseline>> = {
  PotOpen: async () => {
    const w = await potWorld();
    return { w, ix: await potOpenIx(w, ask(w), "credit") };
  },
  HousePotOpen: async () => {
    const w = await potWorld();
    return { w, ix: await potOpenIx(w, ask(w), "house") };
  },
  PotJoin: async () => {
    const { w, o, baker } = await opened();
    return { w, ix: await potJoinIx(w, baker, o, 1, P.SOL) };
  },
  PotVoucherJoin: async () => {
    const { w, o, baker } = await opened();
    expectOk(await load(w, w.voucherAuthority, baker.address, P.SOL));
    return { w, ix: await potVoucherJoinIx(w, baker, o, 1, w.voucherAuthority.address) };
  },
  PotAddPrize: async () => {
    const { w, o } = await opened();
    return { w, ix: await potAddPrizeIx(w, await fundedWallet(w, 1_000n), o, 500n) };
  },
  TeamPotConfirm: async () => {
    const { w, o } = await inReview();
    return { w, ix: await potConfirmIx(w.team, o.pot) };
  },
  TeamPotVoid: async () => {
    // A void the Cake resolved (a baseline proof 90 s late): the team records its cause.
    const { w, o, baker } = await opened();
    expectOk(await joinPot(w, baker, o, 0, P.SOL));
    setTime(w.client, now(w.client) + 200n);
    expectOk((await recordAll(w, o, 0, FROM, 90n)).sent);
    expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
    return { w, ix: await potVoidIx(w.team, o.pot, P.VoidReason.TeamHouseFailure) };
  },
  TeamPotOpenContest: async () => {
    const { w, o } = await inReview();
    return { w, ix: await potContestIx(w.team, o.pot, 1) };
  },
  PotReread: async () => {
    const { w, o, proofs } = await inReview();
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    setTime(w.client, (readPot(w, o.pot).contest_stage_ends_at as bigint) + 1n);
    const [b0, b1, b2, m0, m1, m2] = proofs as Address[];
    return { w, ix: await potRereadIx(o, [b0!, m0!, b1!, m1!, b2!, m2!]) };
  },
  AdminPotDecide: async () => {
    const { w, o } = await inReview();
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
    expectOk(await send(w, [await potContestIx(w.team, o.pot, 2)]));
    return { w, ix: await potDecideIx(w.admin, o.pot, P.ContestDecision.Confirm) };
  },
  PotCreatorCancel: async () => {
    const { w, o } = await opened();
    return { w, ix: await potCancelIx(w.creator, o.pot) };
  },
};

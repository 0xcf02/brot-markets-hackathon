/**
 * Purpose: a resolved pot contested at stage 1 for the LiteSVM tests of the contest (QUESTION-FORMATS-SPEC 1.0.5 section
 *          7.8): its six proofs in the records' order, the stage the Pot keeps, and a page of proofs sent. Split out of
 *          ./questions-pot-contest.test.ts, which keeps stage 1; ./questions-pot-decide.test.ts is stage 2's.
 * Version: 0.1.0
 * Sprint:  49 (the pot's accounts, opening, joins and review; the fix round)
 */
import { expect } from "bun:test";
import type { Address } from "@solana/kit";

import { joinPot, potContestIx, potRereadIx, resolvePot } from "./questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot, type PotAt } from "./questions-pot-kit";
import { expectOk, fundedWallet, now, send, type World } from "./setup";
import * as P from "./program";
import type { UsdcWorld } from "./usdc-support";

export const FROM = [60_000n * E8, 100n * E8, 3_000n * E8];
export const TO = [63_000n * E8, 110n * E8, 2_940n * E8];
export const STAGE1 = 86_400n;
export const STAGE2 = 172_800n;

/** A resolved pot contested at stage 1, with its six proofs in the records' order (each baseline, then its measure). */
export async function contested(usdc = false) {
  const w = await potWorld();
  const o = await openPot(w, ask(w, { usdc }));
  expectOk(o.sent);
  if (!usdc) expectOk(await joinPot(w, await fundedWallet(w), o, 1, P.SOL));
  const [b0, b1, b2, m0, m1, m2] = (await resolvePot(w, o, FROM, TO)) as Address[];
  const proofs = [b0!, m0!, b1!, m1!, b2!, m2!];
  const opened = expectOk(await send(w, [await potContestIx(w.team, o.pot, 1)]));
  const at = now(w.client);
  expect(opened.events.map((e) => [e.name, e.data.stage, e.data.stage_ends_at])).toEqual([
    ["PotContestOpened", 1, at + STAGE1],
  ]);
  return { w, o, proofs, endsAt: at + STAGE1 };
}

export const stage = (w: World, o: PotAt) => {
  const pot = readPot(w, o.pot);
  return [pot.status, pot.contest_state, pot.stage_one_cursor, pot.stage_one_result, pot.final_at];
};

export const reread = async (w: UsdcWorld, o: PotAt, proofs: Address[]) => send(w, [await potRereadIx(o, proofs)]);

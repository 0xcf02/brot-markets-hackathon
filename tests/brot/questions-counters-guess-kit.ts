/**
 * Purpose: what the LiteSVM tests of the guess on a counter share (question 81, Sprint 54): the house's pot on one DAMM v2 pool counting
 *          `BASELINE` at its birth, with a small grid, and the measure recorded `growth` above the baseline and the pot resolved with a claim.
 * Version: 0.1.0
 * Sprint:  54 (the Cake's subjects on sources 6 and 8)
 */
import { generateKeyPairSigner } from "@solana/kit";

import { cakeRecordIx, cakeResolveIx } from "./questions-cake-flow";
import { addresses, setDamm } from "./questions-counters-kit";
import { ask, openPot, PotFormat, potWorld, readPot, ZERO } from "./questions-pot-kit";
import { expectOk, send, setTime } from "./setup";

export const GRID = { min: 0n, max: 1_000n, step: 10n };
export const BASELINE = 1_000n;
export const GROWTH = 335n; // off the grid
export const CROWD: [bigint, bigint][] = [
  [300n, 3n],
  [330n, 1n],
  [340n, 2n],
  [340n, 2n],
  [360n, 1n],
  [500n, 5n],
];

/** The house opens the guess on one pool counting `BASELINE` at birth. */
export async function opened(usdc: boolean, grid = GRID) {
  const w = await potWorld({ formats: 0b1_0000_1111 });
  const [pool] = await addresses(1);
  setDamm(w, pool!, { lpA: BASELINE });
  const operator = (await generateKeyPairSigner()).address;
  const a = ask(w, {
    usdc,
    format: PotFormat.Guess,
    answerCount: 0,
    counters: [{ pool: pool! }],
    values: [grid.min, grid.max, grid.step],
    operators: [operator, ZERO],
  });
  return { w, pool: pool!, at: await openPot(w, a, "house", { extra: [pool!] }) };
}

/** The clock inside the grace after the deadline, the pool's counter `growth` above its baseline, the measure recorded, then `cake_resolve`. */
export async function resolved(r: Awaited<ReturnType<typeof opened>>, growth: bigint, claim: bigint) {
  setTime(r.w.client, (readPot(r.w, r.at.pot).deadline_at as bigint) + 30n);
  setDamm(r.w, r.pool, { lpA: BASELINE + growth });
  expectOk(await send(r.w, [cakeRecordIx(r.at.cake, r.at.pot, 1, 0b1, [r.pool])]));
  return send(r.w, [cakeResolveIx(r.at.cake, r.at.pot, claim)]);
}


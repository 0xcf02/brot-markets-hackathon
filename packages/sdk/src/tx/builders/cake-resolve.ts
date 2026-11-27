/**
 * Purpose: `cake_resolve` (61) and `cake_release` (54), built by the Codama client (QUESTION-FORMATS-SPEC 1.0.6 sections 5.2, 6.7 and 7.8;
 *          split from ./cake.ts in Sprint 52). `cake_resolve` is top level only and also serves a pot's Cake (`pot: true`, at
 *          `["pot_cake", pot]`); a guess pot's resolver claims a **radius** (`radius`: the right one is
 *          `rightGuessRadius`, read/math/pot-guess.ts), which the program checks by a pass over the tally and, when it cannot be right,
 *          replaces with its own median; for any Cake that is not a guess the radius must be 0 (the default: `BadInstructionData`
 *          otherwise). A builder checks nothing a program rule decides (A-10) but that a radius is not negative.
 * Version: 0.1.0
 * Sprint:  52 (lane qw)
 */
import type { Address, Instruction } from "@solana/kit";

import { getCakeReleaseInstruction, getCakeResolveInstruction } from "../../idl/generated/instructions";
import { cakeAddress, potCakeAddress } from "../../read/pdas-questions";

/** `cake_resolve`: top level only; `radius` is a guess pot's claim (an i128, zero or more) and zero for every other Cake. */
export async function buildCakeResolve(a: { owner: Address; pot?: boolean; radius?: bigint }): Promise<Instruction> {
  const radius = a.radius ?? 0n;
  if (radius < 0n) throw new RangeError("a claimed radius is a distance: zero or more");
  const cake = await (a.pot ? potCakeAddress : cakeAddress)(a.owner);
  return getCakeResolveInstruction({ cake, owner: a.owner, radius });
}

/** `cake_release`: a Cake its campaign no longer holds, or never attached once its slot passed; the rent to `payer`. */
export async function buildCakeRelease(a: { owner: Address; payer: Address }): Promise<Instruction> {
  return getCakeReleaseInstruction({ cake: await cakeAddress(a.owner), owner: a.owner, payer: a.payer });
}

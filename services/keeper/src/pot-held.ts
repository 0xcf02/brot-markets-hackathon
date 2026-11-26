/**
 * Purpose: a USDC pot's held payouts, before a round is cut (Sprint 50, lane qs, the fix round: red team RT-1 and RT-3, diff
 *          audit H1; ORCH 2026-11-25, E: "a held payout must never cost other bakers or other pots anything"). A step is
 *          held (usdc-state.ts) when its simulation showed the program would only reserve its payout, because its
 *          recipient has no token account; the keeper never opens one [FD 2026-10-31]. Such a step takes no place in
 *          the round's 24 and is no progress: the plan's steps are split here, before the cut, into the ones that may
 *          go and the ones still waiting, after one batched read of the held recipients' token accounts. A step whose
 *          recipients now all have a usable account (or an escrow route) is released from its hold and goes; a step
 *          still held is alerted (`payout_held`, once per window by the alerter) and left out. A held key is also
 *          dropped when its payment landed, and with its pot (pot-state.ts).
 * Version: 0.1.0
 * Sprint:  50 (lane qs: the fix round)
 */
import type { Address } from "@solana/kit";

import type { LandingContext } from "./landing";
import type { PotStep } from "./pot-plan";
import { potStepKey } from "./pot-plan";
import { payeesOf } from "./usdc-read";
import type { UsdcState } from "./usdc-state";

/**
 * `steps` split into the ones that may be tried and the keys of the ones still held for a missing token account;
 * `checked` keys (read earlier in the pass) are not read again. One batched account read at most.
 */
export async function releaseHolds(
  ctx: { landing: LandingContext; usdc: UsdcState },
  mint: Address,
  steps: readonly PotStep[],
  checked: Set<string>,
): Promise<{ ready: PotStep[]; still: string[] }> {
  const waiting = steps.filter((s) => ctx.usdc.held.has(potStepKey(s)) && !checked.has(potStepKey(s)));
  const wallets = [...new Set(waiting.flatMap((s) => ctx.usdc.held.get(potStepKey(s)) ?? []))] as Address[];
  const payees = wallets.length > 0 ? await payeesOf(ctx, wallets, mint) : new Map<string, string>();
  const still: string[] = [];
  const ready: PotStep[] = [];
  for (const step of steps) {
    const key = potStepKey(step);
    const held = ctx.usdc.held.get(key);
    if (held === undefined) {
      ready.push(step);
      continue;
    }
    if (checked.has(key) || held.some((w) => payees.get(w) === "reserve" || payees.get(w) === undefined)) {
      checked.add(key);
      still.push(key);
      continue;
    }
    ctx.usdc.held.delete(key); // its recipients can take the payout now: it goes with the others
    ready.push(step);
  }
  return { ready, still };
}

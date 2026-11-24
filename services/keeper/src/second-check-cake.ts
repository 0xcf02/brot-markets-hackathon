/**
 * Purpose: the standby's second read of a kind 19 campaign (Sprint 47's fix round; coordinator M6) [ORCH 2026-11-24]:
 *          through RPC B, the campaign's stored result against its Cake's (`readers/cake_answer.rs`'s `decision_of`):
 *          a resolved Cake is YES when answer 0 won and NO otherwise, `observed` its winners' bits; a void Cake is Void
 *          with the Cake's reason and `observed` 0. A match or a mismatch is final; no kind 19 campaign reaches the SDK's
 *          `recheck` default branch, which would re-read it every pass and then queue a false `second_read_unchecked`.
 *          Until lane `qw`'s `recheck` arm for kind 19 lands, the keeper answers here (an open item: switch to it then).
 * Version: 0.1.0
 * Sprint:  47 (lane qs: the fix round)
 */
import type { Address } from "@solana/kit";
import { CakeState, decodeCake, decodeCampaign, fetchRaw, Outcome, VoidReason, type SolanaRpc } from "@brot/sdk/read";

import type { Check } from "./second-check";

const retry = (detail: string): Check => ({ match: null, detail, final: false });

/** What `resolve_campaign` records from a decided Cake, or `null` for an open one. */
export function cakeDecision(cake: { state: CakeState; winners: number; voidReason: VoidReason }) {
  if (cake.state === CakeState.Open) return null;
  if (cake.state === CakeState.Void) return { outcome: Outcome.Void, voidReason: cake.voidReason, observed: 0n };
  const outcome = cake.winners % 2 === 1 ? Outcome.Yes : Outcome.No;
  return { outcome, voidReason: VoidReason.None, observed: BigInt(cake.winners) };
}

export async function checkCake(rpcB: SolanaRpc, at: Address): Promise<Check> {
  const raw = await fetchRaw(rpcB, at);
  if (!raw) return retry("the campaign is not found through RPC B");
  const c = decodeCampaign(raw);
  if (c.outcome === Outcome.Unresolved) return retry("not resolved yet, as RPC B sees it");
  const cakeRaw = await fetchRaw(rpcB, c.metricAccount);
  if (!cakeRaw) return { match: null, detail: "the Cake is closed: nothing to compare", final: true };
  const want = cakeDecision(decodeCake(cakeRaw));
  if (!want) return { match: false, detail: "the campaign is resolved while its Cake is open" };
  const said = `${Outcome[c.outcome]} ${VoidReason[c.voidReason]} observed ${c.observedValue}`;
  const ruled = `${Outcome[want.outcome]} ${VoidReason[want.voidReason]} observed ${want.observed}`;
  const agree = c.outcome === want.outcome && c.voidReason === want.voidReason && c.observedValue === want.observed;
  return agree
    ? { match: true, detail: `the Cake says ${ruled}` }
    : { match: false, detail: `the Cake says ${ruled}; recorded ${said}` };
}

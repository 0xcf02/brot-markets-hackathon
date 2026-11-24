/**
 * Purpose: the second read of kinds 9 and 10, which nothing can read again (Sprint 46, lane qs, the fix round;
 *          coordinator M-1, red team M3). Kind 10 reads the two epoch stakes by syscall, as kind 4 does: final with
 *          nothing compared, no call made. Kind 9's reading is the Clock itself, and any later read of it is later: on
 *          a slot target the campaign's newest `CampaignResolved`, read through RPC B, carries the Clock's slot and
 *          time at the read, and the program's own rule re-derives the verdict from them (clock-place.ts), a final
 *          match or mismatch; an epoch target's start is not in the event, so it is final with nothing compared. Either
 *          way the pass checks each such campaign once: never a `second_read_unchecked` entry for them.
 * Version: 0.1.0
 * Sprint:  46 (the question expansion's services, lane qs)
 *
 * The SDK's `recheck` for kinds 9 and 10 is lane `qw`'s; until it names them, the keeper answers here.
 */
import type { Address } from "@solana/kit";
import { decodeCampaign, fetchRaw, Outcome, searchResolvedEvent, VoidReason, type SolanaRpc } from "@brot/sdk/read";

import { slotVerdict } from "./clock-place";
import { CLOCK_SYSVAR, clockTarget } from "./clock-rules";
import type { Check } from "./second-check";

const nothing = (detail: string): Check => ({ match: null, detail, final: true });
const retry = (detail: string): Check => ({ match: null, detail, final: false });

/** Kind 10: the epoch stakes are read by syscall; nothing can read them again. */
export const checkStakeShare = async (): Promise<Check> =>
  nothing("the epoch stakes are read by syscall (sol_get_epoch_stake): nothing can read them again");

/** Kind 9 `at`, through RPC B: its newest `CampaignResolved` against the program's rule on the read it records. */
export async function checkClock(rpcB: SolanaRpc, at: Address): Promise<Check> {
  const raw = await fetchRaw(rpcB, at);
  if (!raw) return retry("the campaign is not found through RPC B");
  const c = decodeCampaign(raw);
  if (c.outcome === Outcome.Unresolved) return retry("not resolved yet, as RPC B sees it");
  const target = clockTarget(c);
  if (target === null) return nothing("not a slot or epoch target: nothing to compare");
  if (c.metricAccount !== CLOCK_SYSVAR)
    return nothing("an epoch target: its start is not in the event, and the Clock cannot be read again");
  const search = await searchResolvedEvent(rpcB, at);
  if (search.incomplete) return retry(`the event search through RPC B is incomplete: ${search.incomplete}`);
  const event = search.found;
  if (!event) return retry("no CampaignResolved event found through RPC B");
  const want = slotVerdict(target.slot, c.deadlineAt, event.slot, event.resolvedAt);
  const read = `the Clock read at slot ${event.slot}, ${event.resolvedAt}, against N ${target.slot} and D ${c.deadlineAt}`;
  const said = `${Outcome[event.outcome]} ${VoidReason[event.voidReason]}${event.metLate ? " met late" : ""}`;
  if (want === null) return { match: false, detail: `${read} gives no verdict, the event says ${said}` };
  const agree =
    want.outcome === event.outcome &&
    want.voidReason === event.voidReason &&
    want.metLate === event.metLate &&
    event.outcome === c.outcome &&
    event.voidReason === c.voidReason;
  const ruled = `${Outcome[want.outcome]} ${VoidReason[want.voidReason]}${want.metLate ? " met late" : ""}`;
  return agree
    ? { match: true, detail: `${read}: ${ruled}` }
    : { match: false, detail: `${read}: ${ruled}; recorded ${said}` };
}

/**
 * Purpose: how main.ts arms the Clock duties (kinds 9 and 10, clock-duty.ts) on the day's lanes, in one place so a test can walk it as main.ts does
 *          (Sprint 55, lane qs; the differential's M4): the duty's resolution is `tryResolve` on lane W's landing (its simulation and its send), and
 *          its Clock reads ride lane W's client too (`readChainTime`), whatever the cycle's own client is. Without lanes (the standby, a test) both use
 *          `rpc`. `dryRun` is read at each use, as the send gate (`allowed()`) may open or close between two cycles.
 * Version: 0.1.0
 * Sprint:  55 (lane qs)
 */
import { readChainTime, type SolanaRpc } from "@brot/sdk/read";

import { createClockDuties, DUTY_HORIZON_MS, type ClockDuties, type DutyDeps } from "./clock-duty";
import { onLane } from "./day-wire";
import type { LandingContext } from "./landing";
import { tryResolve } from "./resolve";

export function clockDutiesOn(
  o: { landing: Omit<LandingContext, "dryRun">; rpc: SolanaRpc; dryRun: () => boolean } & Pick<DutyDeps, "pace" | "active" | "log" | "alert">,
): ClockDuties {
  return createClockDuties({
    resolve: (open) => tryResolve(onLane({ ...o.landing, dryRun: o.dryRun() }, "W"), open, "W"),
    readClock: () => readChainTime(o.landing.lanes?.W ?? o.rpc), // the Clock duties ride lane W: their reads, simulation and send
    pace: o.pace,
    horizonMs: DUTY_HORIZON_MS,
    ...(o.active ? { active: o.active } : {}),
    ...(o.log ? { log: o.log } : {}),
    ...(o.alert ? { alert: o.alert } : {}),
  });
}

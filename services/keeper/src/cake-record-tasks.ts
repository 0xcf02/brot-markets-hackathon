/**
 * Purpose: the record duties of one open Cake in one call (cake-duty.ts's, split out in Sprint 55 to keep that file under 200 lines):
 *          a stake pool's and the Clock's records, a curve's stamp, since Sprint 55 a counter's measure and since Sprint 56 an R3 Cake's deadline Clock record. Returns how many landed.
 * Version: 0.2.0 (Sprint 56: the ledger Clock record; 0.1.0)
 * Sprint:  55 (lane qs)
 */
import { clockTasks } from "./cake-clock-duty";
import { counterTasks } from "./cake-counter-duty";
import type { CakeTask } from "./cake-duty";
import { ledgerClockTasks } from "./cake-ledger-duty";
import { poolTasks } from "./cake-pool-duty";
import { stampTasks } from "./cake-stamp-duty";

export async function recordTasks(t: CakeTask): Promise<number> {
  return (
    (await poolTasks(t)) +
    (await clockTasks(t)) +
    (await stampTasks(t)) +
    (await counterTasks(t)) +
    (await ledgerClockTasks(t))
  );
}

/**
 * Purpose: keeps the keeper's day from ever ending a cycle (Sprint 54, lane qs, fix round, the red team's L3 and the coordinator's S5). The day's calls
 *          inside the cycle and the loop (`observeHead`, `seen`, `cycleDone`, the F reads around a cycle) are stage 1's counting and telling: nothing
 *          depends on them, so a throw in one is logged ONCE per place (`day-error`, with the place and the error's text) and the cycle goes on,
 *          sending and counting as the plain keeper would. Without it a throw in `observeHead` would end every cycle at its first line, for ever.
 * Version: 0.1.0
 * Sprint:  54 (lane qs, the keeper's day, fix round)
 */
import { log } from "./log";

const told = new Set<string>();

/** Runs `run`; a throw is logged once for `place` and swallowed. Returns `fallback` then. */
export function guardDay<T>(place: string, run: () => T, fallback: T, tell: typeof log = log): T {
  try {
    return run();
  } catch (error) {
    if (!told.has(place)) {
      told.add(place);
      tell("day-error", { place, detail: error instanceof Error ? error.message : String(error) });
    }
    return fallback;
  }
}

/** For tests: forgets what was told. */
export const forgetTold = () => told.clear();

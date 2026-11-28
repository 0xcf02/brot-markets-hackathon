/**
 * Purpose: the keeper's main loop, moved out of main.ts unchanged (Sprint 53, lane qs, so main.ts stays under 200 lines):
 *          one cycle, its log line and the keeper-balance alert, then the wait (the poke wait, paced when KEEPER_PACE=on:
 *          pace.ts). A cycle that throws is logged and the loop goes on. Sprint 37: the indexer's owed USDC escrows are
 *          seeded at start and every 10 cycles.
 * Version: 0.1.0
 * Sprint:  06 (server and primary keeper); 37; RPC round 3, 2026-11-23; 53 (the split)
 */
import type { Alerter } from "./alert";
import type { KeeperConfig } from "./config";
import { errorText, runCycle, type CycleContext } from "./cycle";
import type { KeeperState } from "./health";
import { log } from "./log";
import { createPokeWait, waitMs } from "./pace";
import { seedFromIndexer } from "./usdc-escrows";

export async function mainLoop(o: {
  config: KeeperConfig;
  state: KeeperState;
  cycle: CycleContext;
  pokes: ReturnType<typeof createPokeWait>;
  alerter: Pick<Alerter, "alert">;
  allowed: () => boolean;
}): Promise<never> {
  const { config, state, cycle, pokes, alerter, allowed } = o;
  for (;;) {
    const started = Date.now();
    const slot = pokes.takeSlot();
    cycle.minContextSlot = slot === null ? null : BigInt(slot);
    // Sprint 37: the indexer's owed USDC escrows, at start and every 10 cycles, hints the release reads again on chain.
    if (config.indexerUrl && state.cycles % 10 === 0) await seedFromIndexer(cycle.settle.usdc!, config.indexerUrl);
    try {
      state.last = await runCycle(cycle, config.dryRun || !allowed());
      state.lastError = null;
      state.cycles++;
      const { counts, settle, skipped, durationMs } = state.last;
      const pace = config.pace ? (state.last.pace.hot ?? "quiet") : undefined;
      log("cycle", { openCampaigns: state.last.openCampaigns, counts, skipped, settle, ms: durationMs, pace });
      if (BigInt(state.last.keeperLamports) < config.solFloorLamports) {
        alerter.alert("keeper_sol_low", "keeper", { lamports: Number(state.last.keeperLamports) });
      }
    } catch (error) {
      state.lastError = errorText(error);
      log("cycle-error", { detail: state.lastError });
    }
    const floor = Math.max(0, config.cycleMs - (Date.now() - started));
    const paced = config.pace && state.last && state.lastError === null && allowed();
    const target = paced ? waitMs(state.last!.pace, config.cycleMs, config.pace!.idleMs) : config.cycleMs;
    await pokes.wait(floor, Math.max(floor, target - (Date.now() - started)));
  }
}

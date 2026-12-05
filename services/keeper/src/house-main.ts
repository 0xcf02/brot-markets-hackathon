/**
 * Purpose: the keeper's house mode (Sprint 31; `KEEPER_MODE=house`, its own unit and identity,
 *          deploy/vps/brot-house-opener.service): /healthz on its loopback port with the last house cycle, and one
 *          house cycle (house-open.ts) every KEEPER_CYCLE_MS with the house opener's key. It runs nothing else: no
 *          resolve, no settlement, no watch, since the house opener's role can do nothing but open and cancel house
 *          campaigns. While `house_open_campaign`'s builder is absent the cycle is off, and the log says so once per
 *          cycle. A cycle that throws is logged by its message and the loop goes on; a state file that does not parse
 *          stops the process (house-state.ts), so no id is drawn over the ones it holds.
 * Version: 0.0.1
 * Sprint:  31 (keeper v5, the house opener)
 */
import type { KeyPairSigner } from "@solana/kit";
import type { SolanaRpc } from "@brot/sdk/read";

import type { Alerter } from "./alert";
import type { KeeperConfig } from "./config";
import type { OpsConfig } from "./config-ops";
import { errorText } from "./cycle";
import { keeperBuild } from "./event-watch";
import { houseCycle, type HouseReport } from "./house-open";
import { log } from "./log";
import { startHealth, type KeeperState } from "./health";
import type { V5Builders } from "./v5-builders";

export async function runHouse(o: {
  config: KeeperConfig;
  ops: OpsConfig;
  payer: KeyPairSigner;
  rpc: SolanaRpc;
  alerter: Alerter;
  builders: V5Builders;
}): Promise<never> {
  const { config } = o;
  const state: KeeperState & { house: HouseReport | null } = {
    ...{ cluster: config.cluster, startedAt: new Date().toISOString(), cycles: 0, last: null, lastError: null },
    ...{ mode: "house", settle: "off", house: null },
  };
  startHealth(config.healthHost, config.healthPort, () => state);
  const landing = { rpc: o.rpc, payer: o.payer, fees: o.ops.fees, batchMax: 1, dryRun: config.dryRun };
  for (;;) {
    const started = Date.now();
    try {
      state.house = await houseCycle({
        ...{ landing, cluster: keeperBuild(config.cluster) },
        ...{ schedulePath: config.houseSchedulePath!, statePath: config.houseStatePath },
        ...{ builders: o.builders, alerter: o.alerter },
      });
      state.cycles++;
      state.lastError = null;
      log(state.house.off ? "house-open-off" : "house-cycle", { ...state.house, skipped: state.house.skipped.length });
    } catch (error) {
      state.lastError = errorText(error);
      log("house-cycle-error", { detail: state.lastError });
      if (error instanceof Error && error.name === "StateRefused") process.exit(1);
    }
    await new Promise((done) => setTimeout(done, Math.max(0, config.cycleMs - (Date.now() - started))));
  }
}

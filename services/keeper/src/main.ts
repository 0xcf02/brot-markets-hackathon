/**
 * Purpose: the keeper's entry point. Reads its settings and keypair, serves /healthz on loopback (and POST /restart
 *          on the primary, when its secret is set), and runs one cycle every KEEPER_CYCLE_MS (60 s by default): the
 *          resolve task, the settlement task when KEEPER_SETTLE=on, the Pyth watch and the chain watch's alerts. A
 *          cycle that throws is logged and the loop goes on. In standby mode (KEEPER_MODE=standby) the send gate
 *          stays closed until the watchdog has taken over and the primary does not answer. Since keeper v5 (Sprint 31):
 *          the start refuses an RPC of another cluster (cluster-check.ts, mainnet included), the settlement gets the
 *          v5 builders (v5-builders.ts) and names the steps still off, and KEEPER_MODE=house runs the house opener
 *          alone (house-main.ts).
 *          Since Sprint 33's fix round, the watch reads the house schedule (KEEPER_HOUSE_SCHEDULE) once at start, so
 *          only the house opener's scheduled openings stay silent. Since Sprint 37, the settlement keeps its USDC
 *          memory (usdc-state.ts) and, with KEEPER_INDEXER_URL, reads the indexer's owed escrows at start and hourly.
 *          Since the RPC audit (2026-11-18, the Helius Free plan): the cycle keeps its campaign directory
 *          (directory.ts) and its voucher book (voucher-book.ts), and reads Pyth's programs hourly. Since round 2
 *          (2026-11-20) it also holds back a price campaign's stable proof refusal (refusal-hold.ts). Since round 3
 *          (2026-11-23) it logs its RPC calls by method once a minute (`rpc-minute`, the SDK's rpc-calls.ts).
 * Version: 0.7.2 (round 3: the call count; 0.7.1, round 2: the refusal hold; 0.7.0, RPC audit: the directory, the
 *          voucher book, the hourly Pyth watch;
 *          0.6.0, Sprint 37: USDC; 0.5.1,
 *          Sprint 33: the schedule in the watch; 0.5.0, Sprint 31: keeper v5; 0.4.1, Sprint 16: `settle_invariant`)
 * Sprint:  07 (standby keeper and watchdog); 31 (keeper v5); 37 (lane s37a); RPC audit, 2026-11-18
 *
 * Run: KEEPER_RPC_URL=... KEEPER_KEYPAIR=/path/outside/repo.json bun services/keeper/src/main.ts
 *      KEEPER_DRY_RUN=1 simulates and never sends. KEEPER_SETTLE=on also finalizes, settles and pays.
 */
import { configAddress, createRpcCalls, decodeGlobalConfig, fetchRaw, rpcFor } from "@brot/sdk/read";

import { createAlerter } from "./alert";
import { Backoff, DailyClock } from "./backoff";
import { createChainWatch } from "./chain-watch";
import { scheduledFrom } from "./house-expected";
import { loadConfig } from "./config";
import { loadOpsConfig } from "./config-ops";
import { runCycle, errorText, type CycleContext } from "./cycle";
import { createDirectory } from "./directory";
import { startHealth, type KeeperState } from "./health";
import { log } from "./log";
import { createPythWatch, hourly } from "./pyth-watch";
import { RefusalHold } from "./refusal-hold";
import { handleRestart } from "./restart";
import { setSendGate } from "./send";
import { loadKeeperSigner } from "./signer";
import { loadRestartSecret } from "./secret";
import { startStandby } from "./standby-loop";
import { checkCluster } from "./cluster-check";
import { createPokeWait, waitMs } from "./pace";
import { wakeFor } from "./wake-slot";
import { newPoolMemory } from "./pool-window";
import { runHouse } from "./house-main";
import { requireIndexer, seedFromIndexer } from "./usdc-escrows";
import { createUsdcState } from "./usdc-state";
import { SDK_V5_BUILDERS, stepsOff } from "./v5-builders";
import { newVoucherBook } from "./voucher-book";

const config = loadConfig();
const ops = loadOpsConfig();
const payer = await loadKeeperSigner(config.keypairPath);
// Round 3: the calls by method, one line a minute (the house opener's included); RPC B's, another provider's, apart.
const [calls, callsB] = [createRpcCalls(), createRpcCalls()];
const rpc = rpcFor(config.rpcUrl, calls);
const rpcB = config.rpcUrlB ? rpcFor(config.rpcUrlB, callsB) : null;
setInterval(() => {
  const [counts, countsB] = [calls.take(), callsB.take()];
  if (counts || countsB) log("rpc-minute", { counts: counts ?? {}, ...(countsB ? { rpcB: countsB } : {}) });
}, 60_000).unref();
const alerter = createAlerter();
await checkCluster(rpc, config.cluster);
log("v5-steps", { off: stepsOff(SDK_V5_BUILDERS) });
// Sprint 37's fix round: a keeper that settles on a config with a USDC mint needs the indexer's owed escrows.
const configRaw = await fetchRaw(rpc, await configAddress());
requireIndexer(ops.settle, configRaw ? decodeGlobalConfig(configRaw).usdcMint : null, config.indexerUrl);
if (config.mode === "house") await runHouse({ config, ops, payer, rpc, alerter, builders: SDK_V5_BUILDERS });
const secret = config.restartSecretFile ? await loadRestartSecret(config.restartSecretFile) : null;
const state: KeeperState = {
  cluster: config.cluster,
  startedAt: new Date().toISOString(),
  cycles: 0,
  last: null,
  lastError: null,
  mode: config.mode,
  settle: ops.settle ? "on" : "off",
};
const landing = { rpc, payer, fees: ops.fees, batchMax: ops.batchMax };
const cycle: CycleContext = {
  landing,
  settle: {
    enabled: ops.settle,
    backoff: new Backoff(config.cycleMs),
    claims: new DailyClock(),
    sweepMinLamports: ops.sweepMinLamports,
    invariants: { alerter, raised: new Set() },
    v5: SDK_V5_BUILDERS,
    usdc: createUsdcState(),
    alerter,
    vouchers: newVoucherBook(),
  },
  watch: createChainWatch(alerter, ops.thresholds, ops.idle, Date.now, scheduledFrom(config.houseSchedulePath)),
  pyth: hourly(createPythWatch(config.cluster, alerter)),
  directory: createDirectory(),
  refusals: new RefusalHold(),
  // Sprint 14: the stage-1 re-read, simulated through RPC B first; a keeper without RPC B re-reads nothing.
  contest: rpcB ? { rpcB, alerter, waits: new Map() } : null,
  // Sprint 43: the pool-price windows; it acts only on campaigns of that kind, so it stays on unless said off.
  pool: process.env.KEEPER_POOL === "off" ? null : newPoolMemory(),
};

const restart =
  secret && config.mode === "primary"
    ? (request: Request) => handleRestart(request, { secret, flagPath: config.restartFlagPath, now: Date.now })
    : undefined;
// Round 3: with KEEPER_PACE=on, a quiet cycle waits for our pusher's POST /wake or a turn on the clock (pace.ts).
// The signal names the slot the write landed in: the next head batch is read at it or later (wake-slot.ts).
// /wake is routed only with the pace on (wakeFor); off, it answers 404 like any unknown path.
const pokes = createPokeWait();
const wake = wakeFor(config.pace, (slot) => pokes.poke(slot), () => state.last?.pace.slot ?? null);
startHealth(config.healthHost, config.healthPort, () => state, restart, wake);
log("start", {
  cluster: config.cluster,
  mode: config.mode,
  rpcOrigin: new URL(config.rpcUrl).origin,
  keeper: payer.address,
  cycleMs: config.cycleMs,
  dryRun: config.dryRun,
  settle: ops.settle,
  batchMax: ops.batchMax,
  priorityFee: { floor: ops.fees.floor.toString(), ceiling: ops.fees.ceiling.toString() },
  health: `${config.healthHost}:${config.healthPort}`,
  restartEndpoint: restart !== undefined,
  secondRead: rpcB !== null,
  secondReadOrigin: config.rpcUrlB ? new URL(config.rpcUrlB).origin : null,
});

const standby =
  config.mode === "standby" && secret
    ? startStandby({ config, rpc, rpcB, payer, secret, alerter, landing: { ...landing, dryRun: false } })
    : null;
const allowed = () => (standby ? standby.mayTakeOver() : true);
setSendGate(allowed);

const stop = () => {
  log("stop");
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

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

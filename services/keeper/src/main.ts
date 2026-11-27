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
 *          Since Sprint 46, both RPCs are watched for events the build does not know (event-watch.ts), and the cycle
 *          resolves kinds 9 and 10 on time (clock-duty.ts) and waits out P-1c's closed hours (feed-wait.ts).
 *          Since Sprint 47, kind 19's Cake duties (cake-setup.ts), with Pyth's service key from its credential file.
 *          Since the RPC audit (2026-11-18, the Helius Free plan): the cycle keeps its campaign directory
 *          (directory.ts) and its voucher book (voucher-book.ts), and reads Pyth's programs hourly. Since round 2
 *          (2026-11-20) it also holds back a price campaign's stable proof refusal (refusal-hold.ts). Since round 3
 *          (2026-11-23) it logs its RPC calls by method once a minute (`rpc-minute`, the SDK's rpc-calls.ts), and with
 *          KEEPER_PACE=on a quiet cycle waits for the pusher's signal (pace.ts); the Clock duties' slot time is
 *          measured by slot-pace.ts (this branch's `pace.ts` before the merge of `main`).
 * Version: 0.8.1 (merge of `main`: 0.7.2, round 3: the call count and the pace; 0.7.1, round 2: the refusal hold; 0.7.0,
 *          RPC audit: the directory, the voucher book, the hourly Pyth watch; on this branch 0.8.0, Sprint 47: the Cake
 *          duties; 0.7.0, Sprint 46: unknown events, the Clock's duties; 0.6.0, Sprint 37: USDC; 0.5.1, Sprint 33: the
 *          schedule in the watch; 0.5.0, Sprint 31: keeper v5; 0.4.1, Sprint 16: `settle_invariant`)
 * Sprint:  07 (standby keeper and watchdog); 31 (keeper v5); 37 (lane s37a); 46 (lane qs); 47 (lane qs); RPC audit,
 *          2026-11-18
 *
 * Run: KEEPER_RPC_URL=... KEEPER_KEYPAIR=/path/outside/repo.json bun services/keeper/src/main.ts
 *      KEEPER_DRY_RUN=1 simulates and never sends. KEEPER_SETTLE=on also finalizes, settles and pays.
 */
import { configAddress, createRpcCalls, decodeGlobalConfig, fetchRaw, readChainTime, rpcFor } from "@brot/sdk/read";

import { createAlerter } from "./alert";
import { cakeSetup } from "./cake-setup";
import { createPotScan } from "./pot-chain";
import { Backoff, DailyClock } from "./backoff";
import { createChainWatch } from "./chain-watch";
import { createClockDuties, DUTY_HORIZON_MS } from "./clock-duty";
import { keeperBuild, watchEvents } from "./event-watch";
import { createPaceCache, measurePace } from "./slot-pace";
import { tryResolve } from "./resolve";
import { unknownDetail, unknownKey, type UnknownEvent } from "./unknown-events";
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
setInterval(() => {
  const [counts, countsB] = [calls.take(), callsB.take()];
  if (counts || countsB) log("rpc-minute", { counts: counts ?? {}, ...(countsB ? { rpcB: countsB } : {}) });
}, 60_000).unref();
const alerter = createAlerter();
// Sprint 46: every answer the keeper reads events from is watched for events its build does not know; the keeper goes on.
const build = keeperBuild(config.cluster);
const unknown = (u: UnknownEvent) =>
  void alerter.alert(
    u.why === "undecodable" ? "undecodable_event" : "unknown_event",
    unknownKey(u),
    unknownDetail(u, build),
  );
const rpc = watchEvents(rpcFor(config.rpcUrl, calls), build, unknown);
const rpcB = config.rpcUrlB ? watchEvents(rpcFor(config.rpcUrlB, callsB), build, unknown) : null;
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
// Sprint 47: kind 19's Cake duties in their own loop; KEEPER_CAKE=off keeps only the 30-day backstop's resolution.
const landingNow = () => ({ ...landing, dryRun: config.dryRun || !allowed() });
const cakeOff = process.env.KEEPER_CAKE === "off";
// Sprint 50: the pots' duties share the settlement's USDC memory, so the escrows a pot's payouts move into are released.
const usdc = createUsdcState();
const cake = cakeSetup({
  ...{ rpc, payer, alerter, log, landingFor: landingNow, off: cakeOff, cluster: config.cluster },
  ...{ settle: ops.settle, usdc, active: () => active() }, // `active` is defined with the standby below
});
const cycle: CycleContext = {
  landing,
  settle: {
    enabled: ops.settle,
    backoff: new Backoff(config.cycleMs),
    claims: new DailyClock(),
    sweepMinLamports: ops.sweepMinLamports,
    invariants: { alerter, raised: new Set() },
    v5: SDK_V5_BUILDERS,
    usdc,
    alerter,
    vouchers: newVoucherBook(),
  },
  watch: createChainWatch(alerter, ops.thresholds, ops.idle, Date.now, scheduledFrom(config.houseSchedulePath)),
  pyth: hourly(createPythWatch(config.cluster, alerter)),
  directory: createDirectory(),
  refusals: new RefusalHold(),
  // Sprint 14: the stage-1 re-read, simulated through RPC B first; a keeper without RPC B re-reads nothing.
  contest: rpcB ? { rpcB, alerter, waits: new Map(), failures: new Map(), cakeProofs: cake.cakeProofs } : null,
  // Sprint 43: the pool-price windows; it acts only on campaigns of that kind, so it stays on unless said off.
  pool: process.env.KEEPER_POOL === "off" ? null : newPoolMemory(),
  cake: cake.runner,
  // Sprint 50: the pots, found only while a pot format is on or a pot is known; KEEPER_POTS=off reads none.
  pots: process.env.KEEPER_POTS === "off" ? null : createPotScan(),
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
// Sprint 46's fix round: /healthz also names the armed Clock duties (red team L4).
startHealth(config.healthHost, config.healthPort, () => ({ ...state, duties: cycle.clock?.status() ?? null }), restart, wake);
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
  hermesOrigin: cake.hermesOrigin,
  cakePrices: cake.prices,
});

const standby =
  config.mode === "standby" && secret
    ? startStandby({ config, rpc, rpcB, payer, secret, alerter, landing: { ...landing, dryRun: false } })
    : null;
const allowed = () => (standby ? standby.mayTakeOver() : true);
const active = () => config.mode === "primary" || (standby !== null && standby.mayTakeOver());
setSendGate(allowed);
// Sprint 46: the Clock duties of kinds 9 and 10, through the cycle's landing (its dry run and the send gate apply);
// planned first in every cycle, the first one included, five minutes ahead; a standby with its gate closed reads nothing.
const degraded = (reason: string, key: string, detail: Record<string, string | number>) =>
  void alerter.alert("clock_duty_degraded", `${reason}:${key}`, { reason, ...detail });
const slotPace = createPaceCache(
  () => measurePace(rpc),
  Date.now,
  (problem, detail) => degraded(problem, "pace", detail),
);
cycle.build = build;
cycle.clock = createClockDuties({
  resolve: (open) => tryResolve({ ...landing, dryRun: config.dryRun || !allowed() }, open),
  readClock: () => readChainTime(rpc),
  pace: (maxAgeMs) => slotPace.get(maxAgeMs),
  horizonMs: DUTY_HORIZON_MS,
  active,
  log,
  alert: (reason, campaign, detail) => degraded(reason, campaign, { campaign, ...detail }),
});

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

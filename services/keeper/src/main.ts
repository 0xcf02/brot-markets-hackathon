/**
 * Purpose: the keeper's entry point. Reads its settings and keypair, serves /healthz on loopback (and POST /restart
 *          on the primary, when its secret is set), and runs one cycle every KEEPER_CYCLE_MS (60 s by default): the
 *          resolve task, the settlement task when KEEPER_SETTLE=on, the Pyth watch and the chain watch's alerts. A
 *          cycle that throws is logged and the loop goes on. In standby mode (KEEPER_MODE=standby) the send gate
 *          stays closed until the watchdog has taken over and the primary does not answer. Since keeper v5 (Sprint 31):
 *          the start refuses an RPC of another cluster (cluster-check.ts, mainnet included), the settlement gets the v5
 *          builders (v5-builders.ts) and names the steps still off, and KEEPER_MODE=house runs the house opener alone (house-main.ts). Since Sprint 33's fix
 *          round the watch reads the house schedule once at start; since Sprint 37 the settlement keeps its USDC memory
 *          (usdc-state.ts) and, with KEEPER_INDEXER_URL, reads the indexer's owed escrows at start and hourly. Since
 *          Sprint 46 both RPCs are watched for unknown events (event-watch.ts) and the cycle resolves kinds 9 and 10 on
 *          time (clock-duty.ts) and waits out P-1c's closed hours (feed-wait.ts). Since Sprint 47, kind 19's Cake duties
 *          (cake-setup.ts), with Pyth's service key from its credential file. Since the RPC audit (2026-11-18): the campaign directory, the voucher book and the hourly
 *          Pyth watch; round 2 (2026-11-20): the refusal hold (refusal-hold.ts); round 3 (2026-11-23): the `rpc-minute`
 *          line (the SDK's rpc-calls.ts) and, with KEEPER_PACE=on, a quiet cycle waits for the pusher's signal (pace.ts;
 *          the Clock duties' slot time: slot-pace.ts). Sprint 53's fix round (D27): the keeper's day in calls
 *          (call-budget.ts, KEEPER_DAILY_CALLS), `day` on the minute line. Sprint 54 (the keeper's day, stage 1): six
 *          lane clients over one transport (day-wire.ts, KEEPER_DAY_CALLS and KEEPER_DAY_STATE) that count and tell
 *          (/healthz `day`, `dayStatus` on the minute line) and shut nothing; the house mode builds no day.
 * Version: 0.9.0 (Sprint 54: the day's lanes; 0.8.3, an uncaught error is told redacted: ../scripts/redact-errors.ts; 0.8.2, the day's call budget; 0.8.1:
 *          0.7.2, round 3; 0.7.1, round 2; 0.7.0, RPC audit; 0.8.0, Sprint 47 on this branch; 0.6.0, Sprint 37; 0.5.1, Sprint 33; 0.5.0, Sprint 31)
 * Sprint:  07 (standby keeper and watchdog); 31 (keeper v5); 37 (lane s37a); 46 (lane qs); 47 (lane qs); RPC audit,
 *          2026-11-18; 53's carried lows (worked ahead of Sprint 54); 54 (lane qs, the keeper's day)
 *
 * Run: KEEPER_RPC_URL=... KEEPER_KEYPAIR=/path/outside/repo.json bun services/keeper/src/main.ts
 *      KEEPER_DRY_RUN=1 simulates and never sends. KEEPER_SETTLE=on also finalizes, settles and pays.
 */
import { createDefaultRpcTransport } from "@solana/kit";
import { configAddress, createRpcCalls, decodeGlobalConfig, fetchRaw, rpcFor } from "@brot/sdk/read";

import { createAlerter } from "./alert";
import { cakeSetup } from "./cake-setup";
import { createPotScan } from "./pot-chain";
import { Backoff, DailyClock } from "./backoff";
import { createChainWatch } from "./chain-watch";
import { clockDutiesOn } from "./clock-wire";
import { keeperBuild, watchEvents } from "./event-watch";
import { createPaceCache, measurePace } from "./slot-pace";
import { aheadDetail, aheadKey, unknownDetail, unknownKey, type AheadEvent, type UnknownEvent } from "./unknown-events";
import { scheduledFrom } from "./house-expected";
import { loadConfig } from "./config";
import { loadOpsConfig } from "./config-ops";
import type { CycleContext } from "./cycle";
import { createDirectory } from "./directory";
import { startHealth, type KeeperState } from "./health";
import { log } from "./log";
import { mainLoop } from "./main-loop";
import { logStart, startMinuteLine } from "./main-start";
import { createPythWatch, hourly } from "./pyth-watch";
import { RefusalHold } from "./refusal-hold";
import { handleRestart } from "./restart";
import { setSendGate } from "./send";
import { loadKeeperSigner } from "./signer";
import { loadRestartSecret } from "./secret";
import { startStandby } from "./standby-loop";
import { checkCluster } from "./cluster-check";
import { createPokeWait } from "./pace";
import { wakeFor } from "./wake-slot";
import { newPoolMemory } from "./pool-window";
import { runHouse } from "./house-main";
import { requireIndexer } from "./usdc-escrows";
import { createUsdcState } from "./usdc-state";
import { SDK_V5_BUILDERS, stepsOff } from "./v5-builders";
import { newVoucherBook } from "./voucher-book";
import { createCallBudget, dailyCallsFromEnv, IDLE_CALLS_PACE_OFF, IDLE_CALLS_PACE_ON } from "./call-budget";
import { dayConfigFromEnv } from "./day-config";
import { startDay } from "./day-wire";
import { describeWithStack, installRedactingHandler } from "../scripts/redact-errors";

installRedactingHandler("the keeper", describeWithStack); // first: Bun prints a failed fetch with its keyed URL, and a bare run has no launcher to cut it
const config = loadConfig();
const ops = loadOpsConfig();
const payer = await loadKeeperSigner(config.keypairPath);
// Round 3: the calls by method, one line a minute (the house opener's included); RPC B's, another provider's, apart.
// Sprint 53's fix round (D27): the keeper's day in calls (call-budget.ts) is counted at the same transport, so nothing it sends is missed.
const budget = createCallBudget({
  inner: createRpcCalls(),
  limit: dailyCallsFromEnv(),
  idle: process.env.KEEPER_PACE === "on" ? IDLE_CALLS_PACE_ON : IDLE_CALLS_PACE_OFF,
});
const [calls, callsB] = [budget, createRpcCalls()];
startMinuteLine({ calls, callsB, used: () => budget.used(), day: () => wired, log }); // the `rpc-minute` line, once a minute
const alerter = createAlerter();
// Sprint 46: every answer the keeper reads events from is watched for events the SDK does not decode (and those ahead of its build, Sprint 57); the keeper goes on.
const build = keeperBuild(config.cluster);
const unknown = (u: UnknownEvent) =>
  void alerter.alert(
    u.why === "undecodable" ? "undecodable_event" : "unknown_event",
    unknownKey(u),
    unknownDetail(u, build),
  );
// Sprint 57 (A4): a mainnet-configured keeper reads an upgraded program's events; one notice per discriminator, the answer unchanged.
const ahead = (a: AheadEvent) => void alerter.alert("event_ahead_of_build", aheadKey(a), { ...aheadDetail(a, build) });
// Sprint 54, the keeper's day (stage 1: counts and tells, shuts nothing; KEEPER_DAY=off builds none: one client, no file, as house mode): the mode is read BEFORE the day is built (the house opener builds none and starts
// as today) and the file is written BEFORE the first call; six clients, one a lane, over one transport, each also feeding `budget`.
const dayConfig = config.mode === "house" || process.env.KEEPER_DAY === "off" ? null : dayConfigFromEnv(process.env, ops.batchMax);
dayConfig?.warnings.forEach((warning) => log("day-config", { warning }));
const wired = dayConfig && startDay({ config: dayConfig, transport: createDefaultRpcTransport({ url: config.rpcUrl }), cluster: config.cluster, cycleMs: config.cycleMs, batchMax: ops.batchMax, also: budget, wrap: (r) => watchEvents(r, build, unknown, ahead), plain: true, timer: true });
const rpc = wired?.rpc ?? watchEvents(rpcFor(config.rpcUrl, calls), build, unknown, ahead);
const rpcB = config.rpcUrlB ? watchEvents(rpcFor(config.rpcUrlB, callsB), build, unknown, ahead) : null;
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
const landing = { rpc, payer, fees: ops.fees, batchMax: ops.batchMax, ...(wired ? { lanes: wired.lanes } : {}) };
// Sprint 47: kind 19's Cake duties in their own loop; KEEPER_CAKE=off keeps only the 30-day backstop's resolution.
const landingNow = () => ({ ...landing, dryRun: config.dryRun || !allowed() });
const cakeOff = process.env.KEEPER_CAKE === "off";
// Sprint 50: the pots' duties share the settlement's USDC memory, so the escrows a pot's payouts move into are released.
const usdc = createUsdcState();
const cake = cakeSetup({
  ...{ rpc, wRpc: wired?.lanes.W, payer, alerter, log, landingFor: landingNow, off: cakeOff, cluster: config.cluster, calls: budget },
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
  contest: rpcB ? { rpcB, alerter, waits: new Map(), failures: new Map(), cakeProofs: cake.cakeProofs, potPage: cake.potPage } : null,
  // Sprint 43: the pool-price windows; it acts only on campaigns of that kind, so it stays on unless said off.
  pool: process.env.KEEPER_POOL === "off" ? null : newPoolMemory(),
  cake: cake.runner,
  // Sprint 50: the pots, found only while a pot format is on or a pot is known; KEEPER_POTS=off reads none.
  pots: process.env.KEEPER_POTS === "off" ? null : createPotScan(),
  day: wired,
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
startHealth(config.healthHost, config.healthPort, () => ({ ...state, duties: cycle.clock?.status() ?? null, day: wired?.day.status() ?? null }), restart, wake);
logStart({ config, ops, payer, restart: restart !== undefined, rpcB: rpcB !== null, cake });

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
cycle.clock = clockDutiesOn({
  ...{ landing, rpc, dryRun: () => config.dryRun || !allowed(), pace: (maxAgeMs) => slotPace.get(maxAgeMs) },
  ...{ active, log, alert: (reason, campaign, detail) => degraded(reason, campaign, { campaign, ...detail }) },
});

const stop = () => (log("stop"), wired?.stop() /* the day file's clean-stop mark */, process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

await mainLoop({ config, state, cycle, pokes, alerter, allowed, day: wired });

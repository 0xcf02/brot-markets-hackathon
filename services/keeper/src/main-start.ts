/**
 * Purpose: the keeper's `start` log line, moved out of main.ts unchanged (Sprint 53, lane qs, so main.ts stays under 200
 *          lines): the cluster, the mode, the RPC's origin (never its URL), the keeper's address and the settings that
 *          matter to an operator reading the journal. No key, no secret.
 * Version: 0.1.0
 * Sprint:  06 (server and primary keeper); 47; 53 (the split)
 */
import type { Address } from "@solana/kit";
import type { RpcCalls } from "@brot/sdk/read";

import type { KeeperConfig } from "./config";
import type { OpsConfig } from "./config-ops";
import type { Day } from "./day-wire";
import { minuteLine } from "./day-wire";
import { log } from "./log";

export function logStart(o: {
  config: KeeperConfig;
  ops: OpsConfig;
  payer: { address: Address };
  restart: boolean;
  rpcB: boolean;
  cake: { hermesOrigin: string | null; prices: string };
}) {
  const { config, ops, payer, cake } = o;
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
    restartEndpoint: o.restart,
    secondRead: o.rpcB,
    secondReadOrigin: config.rpcUrlB ? new URL(config.rpcUrlB).origin : null,
    hermesOrigin: cake.hermesOrigin,
    cakePrices: cake.prices,
  });
}

/** RPC round 3: the calls by method, one line a minute (`rpc-minute`); RPC B's apart; since Sprint 54, with the day's status. */
export function startMinuteLine(o: {
  calls: RpcCalls;
  callsB: RpcCalls;
  used: () => number;
  day: () => Day | null;
  log: (event: string, fields: Record<string, unknown>) => void;
}) {
  setInterval(() => {
    const [counts, countsB] = [o.calls.take(), o.callsB.take()];
    if (counts || countsB) o.log("rpc-minute", minuteLine({ counts, countsB, used: o.used(), day: o.day() }));
  }, 60_000).unref();
}

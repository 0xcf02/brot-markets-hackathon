/**
 * Purpose: the keeper's settings, read from its environment only: the RPC URL (a secret, so the log shows its
 *          origin and never the path or the query), the keeper's keypair file, the cluster, the cycle length,
 *          the dry-run switch, the health address, and (Sprint 07) the mode (primary or standby), the watchdog,
 *          the second RPC, the restart secret's file and the review queue. Nothing is read from the repository.
 *          The two RPC URLs carry the provider's key: each is read from the systemd credential file its `*_FILE`
 *          variable names (T13; the unit's LoadCredential=), or from the variable itself on a development machine;
 *          the file wins. The settings beyond these are config-ops.ts's. Since Sprint 31 (keeper v5): the `mainnet`
 *          cluster, which the start checks against the RPC's genesis hash (cluster-check.ts), and the `house` mode, the
 *          house opener's own process (house-open.ts) with its schedule file and the file it persists each id in.
 *          Since Sprint 37, the indexer on loopback (`KEEPER_INDEXER_URL`), for the owed USDC escrows. Since RPC round 3
 *          (2026-11-23), the pace (`KEEPER_PACE`, off by default; `KEEPER_IDLE_MS`), for the primary only.
 * Version: 0.6.0 (round 3: the pace; 0.5.0, Sprint 37: the indexer's URL; 0.4.0, Sprint 31: mainnet and the house
 *          mode; 0.3.0, Sprint 07 carry-over: the RPC URLs as credentials)
 * Sprint:  07 (standby keeper and watchdog); 31 (keeper v5); 37 (lane s37a); RPC round 3
 */
import { readFileSync } from "node:fs";

export type KeeperMode = "primary" | "standby" | "house";
export type KeeperCluster = "devnet" | "local" | "mainnet";

export type KeeperConfig = {
  rpcUrl: string;
  keypairPath: string;
  cluster: KeeperCluster;
  /** House mode only: the team's schedule of house openings, and the file each opening's id is persisted in first. */
  houseSchedulePath: string | null;
  houseStatePath: string;
  cycleMs: number;
  dryRun: boolean;
  healthHost: string;
  healthPort: number;
  mode: KeeperMode;
  /** Standby only: the primary's ops address (GET /healthz, POST /restart). A URL, so it is never logged whole. */
  primaryUrl: string | null;
  /** Standby only: the second RPC company (the second read). Absent: the second read is off, and logged as off. */
  rpcUrlB: string | null;
  /** The HMAC secret of POST /restart, read from this file (a credential), never from the environment. */
  restartSecretFile: string | null;
  /** Primary: the flag file that POST /restart writes; a root-owned path unit restarts the keeper when it appears. */
  restartFlagPath: string;
  /** Standby: the review queue (JSON lines) that second-read mismatches are appended to. */
  reviewQueuePath: string;
  /** Standby: the continuous feed watcher's interval for price campaigns. */
  watchMs: number;
  /** Standby: how often the watchdog probes the primary (5 minutes). */
  watchdogMs: number;
  /** Standby: silence after which the watchdog asks for a restart (10 minutes). */
  takeoverAfterMs: number;
  /** Standby: restart requests before the standby takes over (3). */
  restartTries: number;
  /** The SOL floor of the keeper wallet; below it an alert fires. Default 0.5 SOL, an assumption to confirm. */
  solFloorLamports: bigint;
  /** Sprint 37: the indexer on loopback, whose owed USDC escrows the keeper releases (usdc-escrows.ts); absent: none. */
  indexerUrl?: string;
  /** Round 3: KEEPER_PACE=on (primary only): a quiet cycle waits for a price write or a turn on the clock, at most
   *  `idleMs` (KEEPER_IDLE_MS: 40 s by default, refused under the cycle or over 40 s), never less than the cycle. */
  pace?: { idleMs: number };
};

type Env = Record<string, string | undefined>;

/** The pace's longest wait (KEEPER_IDLE_MS): an unsignalled write is read under about 45 s old (pace.ts). */
export const IDLE_MAX_MS = 40_000;

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** A secret from the credential file `NAME_FILE` names (read once, never logged), or from `NAME` itself. */
function secret(env: Env, name: string, read: (path: string) => string): string | null {
  const file = env[`${name}_FILE`]?.trim();
  if (file) return read(file).trim() || null;
  return env[name]?.trim() || null;
}

function optional(env: Env, name: string): string | null {
  return env[name]?.trim() || null;
}

function positiveInt(env: Env, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive whole number`);
  return value;
}

function url(env: Env, name: string, read?: (path: string) => string): string | null {
  const value = read ? secret(env, name, read) : optional(env, name);
  if (value === null) return null;
  try {
    new URL(value);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  return value;
}

/** Reads the settings or throws naming the variable that is wrong; the message never echoes a value. */
export function loadConfig(
  env: Env = process.env,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): KeeperConfig {
  const rpcUrl = url(env, "KEEPER_RPC_URL", read);
  if (rpcUrl === null) throw new Error("KEEPER_RPC_URL is not set");
  const cluster = (env.KEEPER_CLUSTER?.trim() || "devnet") as KeeperCluster;
  if (!["devnet", "local", "mainnet"].includes(cluster))
    throw new Error("KEEPER_CLUSTER must be devnet, local or mainnet");
  const healthHost = env.KEEPER_HEALTH_HOST?.trim() || "127.0.0.1";
  if (!LOOPBACK.has(healthHost)) throw new Error("KEEPER_HEALTH_HOST must be a loopback address");
  const mode = (env.KEEPER_MODE?.trim() || "primary") as KeeperMode;
  if (!["primary", "standby", "house"].includes(mode)) throw new Error("KEEPER_MODE must be primary, standby or house");
  const config: KeeperConfig = {
    rpcUrl,
    keypairPath: required(env, "KEEPER_KEYPAIR"),
    cluster,
    houseSchedulePath: optional(env, "KEEPER_HOUSE_SCHEDULE"),
    houseStatePath: optional(env, "KEEPER_HOUSE_STATE") ?? "/var/lib/brot-house/house-state.json",
    cycleMs: positiveInt(env, "KEEPER_CYCLE_MS", 60_000),
    dryRun: env.KEEPER_DRY_RUN === "1",
    healthHost,
    healthPort: positiveInt(env, "KEEPER_HEALTH_PORT", 4210),
    mode,
    primaryUrl: url(env, "KEEPER_PRIMARY_URL"),
    rpcUrlB: url(env, "KEEPER_RPC_URL_B", read),
    restartSecretFile: optional(env, "KEEPER_RESTART_SECRET_FILE"),
    restartFlagPath: optional(env, "KEEPER_RESTART_FLAG") ?? "/run/brot-markets/restart.flag",
    reviewQueuePath: optional(env, "KEEPER_REVIEW_QUEUE") ?? "/var/lib/brot-markets/review-queue.jsonl",
    watchMs: positiveInt(env, "KEEPER_WATCH_MS", 5_000),
    watchdogMs: positiveInt(env, "KEEPER_WATCHDOG_MS", 300_000),
    takeoverAfterMs: positiveInt(env, "KEEPER_TAKEOVER_AFTER_MS", 600_000),
    restartTries: positiveInt(env, "KEEPER_RESTART_TRIES", 3),
    solFloorLamports: BigInt(positiveInt(env, "KEEPER_SOL_FLOOR_LAMPORTS", 500_000_000)),
  };
  const indexerUrl = url(env, "KEEPER_INDEXER_URL");
  if (indexerUrl) config.indexerUrl = indexerUrl;
  if (config.indexerUrl && !LOOPBACK.has(new URL(config.indexerUrl).hostname.replace(/^\[|\]$/g, "")))
    throw new Error("KEEPER_INDEXER_URL must be a loopback address");
  if (mode === "standby") {
    if (!config.primaryUrl) throw new Error("KEEPER_PRIMARY_URL is not set (standby mode)");
    if (!config.restartSecretFile) throw new Error("KEEPER_RESTART_SECRET_FILE is not set (standby mode)");
  }
  if (mode === "house" && !config.houseSchedulePath) throw new Error("KEEPER_HOUSE_SCHEDULE is not set (house mode)");
  const pace = env.KEEPER_PACE?.trim() || "off";
  if (pace !== "on" && pace !== "off") throw new Error("KEEPER_PACE must be on or off");
  if (pace === "on" && mode === "primary") {
    const idleMs = positiveInt(env, "KEEPER_IDLE_MS", 40_000);
    // The review: above 40 s an unsignalled write can be read past its 60 s proof life (pace.ts).
    if (idleMs < config.cycleMs || idleMs > IDLE_MAX_MS)
      throw new Error(`KEEPER_IDLE_MS must be from KEEPER_CYCLE_MS to ${IDLE_MAX_MS}`);
    config.pace = { idleMs };
  }
  return config;
}

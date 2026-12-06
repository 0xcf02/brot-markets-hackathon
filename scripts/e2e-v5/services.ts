/**
 * Purpose: the v5 stack's services (Sprint 36 lane s36b), each a child process of the stack's supervisor with its own
 *          environment and log file under the run's `logs/`: the indexer, the read API, the settlement keeper, the house
 *          opener (KEEPER_MODE=house), the `brot-rpc` relay, the ledger and the site (`next start` of the build stack.sh
 *          made). Every listener binds 127.0.0.1 on its port of ports.ts; every upstream is the local surfnet; every
 *          token is random per run and lives only in this process's memory and the children's environment. The keeper's
 *          settlement can be switched between "resolve" (KEEPER_SETTLE=off) and "settle" by the pass (stack-run.ts).
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 *
 * Where the team panel lives: the site's own `/admin` (app/app/admin, features/admin), served by `next start`; its
 * server calls the indexer's private metrics route (ADMIN_INDEXER_URL) and the ledger's panel routes
 * (ADMIN_LEDGER_URL); every on-chain act it offers is signed by the connected role wallet in the browser.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { join } from "node:path";

import { PORTS, RPC_URL, SITE_ORIGIN } from "./ports";
import type { World } from "./world";

const local = (port: number) => `http://127.0.0.1:${port}`;
const token = () => randomBytes(32).toString("hex");

export type Service = { name: string; cmd: string[]; cwd?: string; env: Record<string, string>; port: number };

/** Every service's command and environment for `world` in the run folder `dir`. */
export function servicesOf(dir: string, world: World, keeperMode: "resolve" | "settle"): Service[] {
  const a = world.addresses;
  const keys = (name: string) => join(world.keysDir, `${name}.json`);
  const tokens = { indexer: token(), ledgerPanel: token(), ledgerAdmin: token(), session: token() };
  const indexerDb = join(dir, "indexer.sqlite");
  const team = [a.team1!, a.team2!, a.admin!];
  const usdc: Record<string, string> = world.usdcMint ? { RELAY_USDC_MINTS: world.usdcMint } : {};
  return [
    {
      name: "indexer",
      cmd: ["bun", "services/indexer/src/main.ts"],
      port: PORTS.indexer,
      env: {
        ...{ INDEXER_RPC_URL: RPC_URL, INDEXER_WS_URL: `ws://127.0.0.1:${PORTS.ws}`, INDEXER_DB_PATH: indexerDb },
        ...{ INDEXER_POLL_MS: "2000", INDEXER_FEED_POLL_MS: "5000", INDEXER_API_HOST: "127.0.0.1" },
        INDEXER_CLUSTER: "local", // Sprint 57: the start refuses an RPC that is not the cluster named (unset means devnet)
        ...{ INDEXER_API_PORT: String(PORTS.indexer), INDEXER_ADMIN_TOKEN: tokens.indexer },
      },
    },
    {
      name: "api",
      cmd: ["bun", "services/api/src/main.ts"],
      port: PORTS.api,
      env: {
        ...{ API_RPC_URL: RPC_URL, API_CLUSTER: "local", API_HOST: "127.0.0.1", API_PORT: String(PORTS.api) },
        ...{ API_REFRESH_MS: "3000", API_CORS_ORIGIN: SITE_ORIGIN, API_PRICE_REFRESH_MS: "15000" },
        ...{ API_ENTRIES_ALLOWED: "on", API_INDEXER_URL: local(PORTS.indexer), API_LEDGER_URL: local(PORTS.ledger) },
      },
    },
    {
      name: "keeper",
      cmd: ["bun", "services/keeper/src/main.ts"],
      port: PORTS.keeper,
      env: {
        ...{ KEEPER_RPC_URL: RPC_URL, KEEPER_KEYPAIR: keys("keeper"), KEEPER_CLUSTER: "local" },
        ...{ KEEPER_CYCLE_MS: "5000", KEEPER_DRY_RUN: "0", KEEPER_SETTLE: keeperMode === "settle" ? "on" : "off" },
        ...{ KEEPER_HEALTH_HOST: "127.0.0.1", KEEPER_HEALTH_PORT: String(PORTS.keeper) },
        ...{ KEEPER_INDEXER_URL: local(PORTS.indexer), KEEPER_RESTART_FLAG: join(dir, "keeper-restart.flag") },
        ...{ KEEPER_REVIEW_QUEUE: join(dir, "review-queue.jsonl"), KEEPER_SWEEP_MIN_LAMPORTS: "0" },
      },
    },
    {
      name: "house",
      cmd: ["bun", "services/keeper/src/main.ts"],
      port: PORTS.house,
      env: {
        ...{ KEEPER_MODE: "house", KEEPER_RPC_URL: RPC_URL, KEEPER_KEYPAIR: keys("house-opener") },
        ...{ KEEPER_CLUSTER: "local", KEEPER_CYCLE_MS: "10000", KEEPER_DRY_RUN: "0" },
        ...{ KEEPER_HEALTH_HOST: "127.0.0.1", KEEPER_HEALTH_PORT: String(PORTS.house) },
        ...{ KEEPER_HOUSE_SCHEDULE: join(dir, "house-schedule.json"), KEEPER_HOUSE_STATE: join(dir, "house.json") },
      },
    },
    {
      name: "relay",
      cmd: ["bun", "services/rpc/src/main.ts"],
      port: PORTS.relay,
      env: {
        ...{ RELAY_UPSTREAM_URL: RPC_URL, RELAY_HOST: "127.0.0.1", RELAY_PORT: String(PORTS.relay) },
        ...{ RELAY_CORS_ORIGIN: SITE_ORIGIN, RELAY_RATE_PER_SECOND: "100000", RELAY_BURST: "1000000" },
        ...{ RELAY_DAILY_BUDGET: "100000000", RELAY_CACHE_MS: "1", ...usdc },
      },
    },
    {
      name: "ledger",
      cmd: ["bun", "services/ledger/src/main.ts"],
      port: PORTS.ledger,
      env: {
        // LEDGER_PRICE_SOURCE=off: the chain source takes an https:// RPC only (services/ledger/src/config.ts:92).
        ...{ LEDGER_DATA_DIR: join(dir, "ledger"), LEDGER_HOST: "127.0.0.1", LEDGER_PORT: String(PORTS.ledger) },
        ...{ LEDGER_CLUSTER: "local", LEDGER_PRICE_SOURCE: "off", LEDGER_INDEXER_PATH: indexerDb },
        ...{ LEDGER_PANEL_TOKEN: tokens.ledgerPanel, LEDGER_ADMIN_TOKEN: tokens.ledgerAdmin },
        ...{ LEDGER_RECORD_SIGNERS: team.join(","), LEDGER_VOUCHER_AUTHORITY: a["voucher-authority"]! },
      },
    },
    {
      name: "site",
      cmd: ["node_modules/.bin/next", "start", "-p", String(PORTS.site), "-H", "127.0.0.1"],
      cwd: "app",
      port: PORTS.site,
      env: {
        ...{ NEXT_TELEMETRY_DISABLED: "1", ADMIN_SESSION_SECRET: tokens.session, ADMIN_ORIGIN: SITE_ORIGIN },
        ...{ ADMIN_INDEXER_URL: local(PORTS.indexer), ADMIN_INDEXER_TOKEN: tokens.indexer },
        ...{ ADMIN_LEDGER_URL: local(PORTS.ledger), ADMIN_LEDGER_TOKEN: tokens.ledgerPanel },
        ADMIN_WALLET_ROLES: `${a.admin}=Admin,${a.team1}=Team 1,${a.team2}=Team 2`,
      },
    },
  ];
}

/** Starts `s` with its output appended to `logs/<name>.log`; the child inherits nothing else of the supervisor's. */
export function startService(dir: string, s: Service): ChildProcess {
  const log = createWriteStream(join(dir, "logs", `${s.name}.log`), { flags: "a" });
  const base = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", NODE_ENV: "production" };
  const child = spawn(s.cmd[0]!, s.cmd.slice(1), {
    cwd: s.cwd ?? process.cwd(),
    env: { ...base, ...s.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.pipe(log);
  child.stderr?.pipe(log);
  return child;
}
